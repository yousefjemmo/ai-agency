// The agent engine: decides which agent works next and runs it.
import type { Sql } from "@/lib/db";
import { logEvent } from "@/lib/events";
import { sendMessage } from "@/lib/messages";
import { ACTOR_NAMES } from "@/lib/labels";
import { activityFor, runClaude, type RunOutcome } from "./claude-runner";
import { systemPrompt } from "./prompts";
import { isAgentId, type AgentId } from "./roster";

export type EngineConfig = {
  databaseUrl: string;
  maxParallel: number;
  runTimeoutMs: number;
  maxRunsPerAgentPerHour: number;
  limitBackoffMs: number;
  maxAttempts: number;
  modelOverride?: string;
  version: string;
};

const SPECIALIST_TASK_MESSAGE_KINDS = ["assignment", "correction_request"];
const MODEL_IDS: Record<string, string> = { opus: "opus", sonnet: "sonnet", haiku: "haiku" };

export class Engine {
  private running = new Set<Promise<void>>();
  private stopped = false;

  constructor(private sql: Sql, private cfg: EngineConfig, private log: (m: string) => void = console.log) {}

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------
  async start() {
    const sql = this.sql;
    // Recover from a crash: tasks that were running are queued again.
    const stale = await sql`
      UPDATE tasks SET status = 'pending', retry_at = NULL WHERE status = 'in_progress' RETURNING id`;
    await sql`UPDATE agent_runs SET status = 'failed', error = 'Engine restarted', finished_at = now() WHERE status = 'running'`;
    await sql`UPDATE agents SET status = CASE WHEN active THEN 'idle' ELSE 'offline' END, current_task_id = NULL, updated_at = now()`;
    await sql`
      INSERT INTO engine_status (id, started_at, heartbeat_at, version) VALUES (1, now(), now(), ${this.cfg.version})
      ON CONFLICT (id) DO UPDATE SET started_at = now(), heartbeat_at = now(), version = EXCLUDED.version, note = NULL`;
    await logEvent(sql, { actor: "system", type: "engine_started", payload: { recovered: stale.length } });
    this.log(`engine started (recovered ${stale.length} task(s))`);
  }

  async stop() {
    this.stopped = true;
    await Promise.allSettled([...this.running]);
    await this.sql`UPDATE agents SET status = 'offline', current_task_id = NULL, updated_at = now()`;
    await this.sql`UPDATE engine_status SET heartbeat_at = now() - interval '1 hour', note = 'stopped'`;
  }

  async heartbeat() {
    await this.sql`UPDATE engine_status SET heartbeat_at = now() WHERE id = 1`;
  }

  /** One scheduling round. Returns how many tasks were started. */
  async tick(): Promise<number> {
    if (this.stopped) return 0;
    await this.createInboxTasks();
    let started = 0;
    while (this.running.size < this.cfg.maxParallel) {
      const task = await this.claimNextTask();
      if (!task) break;
      const p = this.execute(task).catch((e) => this.log(`task ${task.id} crashed: ${e}`));
      this.running.add(p);
      p.finally(() => this.running.delete(p));
      started++;
    }
    return started;
  }

  /** Waits until every running task has finished (used by tests and shutdown). */
  async idle() {
    while (this.running.size) await Promise.allSettled([...this.running]);
  }

  // ---------------------------------------------------------------------------
  // Scheduling
  // ---------------------------------------------------------------------------
  /** An agent with unread messages gets an "inbox" task. */
  async createInboxTasks() {
    await this.sql`
      INSERT INTO tasks (agent_id, assigned_by, kind, status)
      SELECT a.id, 'system', 'inbox', 'pending' FROM agents a
      WHERE a.active
        AND EXISTS (
          SELECT 1 FROM messages m
          WHERE m.recipient = a.id AND m.id > a.last_read_message_id
            AND NOT (a.id NOT IN ('ceo', 'team_leader') AND m.kind IN ${this.sql(SPECIALIST_TASK_MESSAGE_KINDS)}))
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.agent_id = a.id AND t.kind = 'inbox' AND t.status IN ('pending', 'in_progress'))
      ON CONFLICT DO NOTHING`;
  }

  async claimNextTask() {
    const [t] = await this.sql`
      UPDATE tasks SET status = 'in_progress', attempts = attempts + 1, started_at = now(), retry_at = NULL
      WHERE id = (
        SELECT t.id FROM tasks t JOIN agents a ON a.id = t.agent_id
        WHERE t.status = 'pending' AND a.active
          AND (t.retry_at IS NULL OR t.retry_at <= now())
          AND NOT EXISTS (SELECT 1 FROM tasks r WHERE r.agent_id = t.agent_id AND r.status = 'in_progress')
          AND (SELECT count(*) FROM agent_runs ar WHERE ar.agent_id = t.agent_id
               AND ar.started_at > now() - interval '1 hour') < ${this.cfg.maxRunsPerAgentPerHour}
        ORDER BY (t.kind = 'inbox') DESC, t.created_at
        LIMIT 1 FOR UPDATE OF t SKIP LOCKED)
      RETURNING *`;
    return t ?? null;
  }

  // ---------------------------------------------------------------------------
  // Execution
  // ---------------------------------------------------------------------------
  private async execute(task: Record<string, any>) {
    const sql = this.sql;
    const agentId = task.agent_id as string;
    if (!isAgentId(agentId)) throw new Error(`unknown agent ${agentId}`);
    const [agent] = await sql`SELECT * FROM agents WHERE id = ${agentId}`;
    const model = this.cfg.modelOverride || MODEL_IDS[agent.model] || agent.model;

    const { prompt, readUpTo, readFrom } = await this.buildPrompt(task, agentId, agent.last_read_message_id);
    if (task.kind === "inbox" && readFrom !== null) {
      // Remember which messages this inbox task covers, so a later "Try again" can re-read them.
      await sql`UPDATE tasks SET input = ${sql.json({ firstMessageId: readFrom, lastMessageId: readUpTo } as never)} WHERE id = ${task.id}`;
    }
    if (task.kind === "inbox" && readUpTo === null) {
      // Messages were read by an earlier run in the meantime.
      await sql`UPDATE tasks SET status = 'cancelled', finished_at = now() WHERE id = ${task.id}`;
      return;
    }

    await sql`UPDATE agents SET status = 'working', current_task_id = ${task.id}, updated_at = now() WHERE id = ${agentId}`;
    const [run] = await sql`INSERT INTO agent_runs (task_id, agent_id, model) VALUES (${task.id}, ${agentId}, ${model}) RETURNING id`;
    await logEvent(sql, {
      actor: agentId, type: "task_started", projectId: task.project_id, taskId: task.id,
      payload: { kind: task.kind, attempt: task.attempts, run: run.id },
    });
    this.log(`${agentId}: started ${task.kind} task ${task.id} (attempt ${task.attempts})`);

    const toolEvents: Promise<unknown>[] = [];
    const outcome = await runClaude({
      agentId, model, prompt, taskId: task.id,
      systemPrompt: systemPrompt(agentId),
      databaseUrl: this.cfg.databaseUrl,
      timeoutMs: this.cfg.runTimeoutMs,
      onToolCall: ({ tool, input }) => {
        const inputProject = (input as { project_id?: unknown } | null)?.project_id;
        const projectId = task.project_id ?? (typeof inputProject === "string" && /^[0-9a-f-]{36}$/.test(inputProject) ? inputProject : null);
        toolEvents.push(logEvent(sql, {
          actor: agentId, type: "tool_call", projectId, taskId: task.id,
          payload: { tool: tool.replace(/^mcp__agency__/, ""), activity: activityFor(tool), detail: describeInput(tool, input) },
        }));
      },
    });
    await Promise.allSettled(toolEvents);
    await sql`
      UPDATE agent_runs SET status = ${outcome.status}, finished_at = now(), num_turns = ${outcome.numTurns},
        duration_ms = ${outcome.durationMs}, usage = ${outcome.usage ? sql.json(outcome.usage as never) : null},
        error = ${outcome.error}, final_text = ${outcome.finalText?.slice(0, 8000) ?? null}
      WHERE id = ${run.id}`;

    await this.finish(task, agentId, outcome, readUpTo);
  }

  private async finish(task: Record<string, any>, agentId: AgentId, outcome: RunOutcome, readUpTo: number | null) {
    const sql = this.sql;
    const [fresh] = await sql`SELECT status FROM tasks WHERE id = ${task.id}`;

    if (outcome.status === "succeeded") {
      if (task.kind === "inbox") {
        await sql`UPDATE agents SET last_read_message_id = greatest(last_read_message_id, ${readUpTo}) WHERE id = ${agentId}`;
        await sql`UPDATE tasks SET status = 'completed', finished_at = now(), result_summary = ${outcome.finalText?.slice(0, 500) ?? null}
                  WHERE id = ${task.id}`;
      } else if (fresh.status === "in_progress") {
        // The agent stopped without submitting its work.
        return this.retryOrFail(task, agentId, "Finished without submitting the result.", false);
      }
      await logEvent(sql, { actor: agentId, type: "task_completed", projectId: task.project_id, taskId: task.id, payload: { kind: task.kind } });
      this.log(`${agentId}: finished ${task.kind} task ${task.id}`);
      return this.setIdle(agentId);
    }

    if (fresh.status !== "in_progress") {
      // The agent delivered its work but the process ended with an error afterwards. Keep the work.
      await logEvent(sql, { actor: agentId, type: "task_completed", projectId: task.project_id, taskId: task.id, payload: { kind: task.kind, warning: outcome.error } });
      return this.setIdle(agentId);
    }

    if (outcome.status === "limited") {
      const retryAt = new Date(Date.now() + this.cfg.limitBackoffMs);
      await sql`UPDATE tasks SET status = 'pending', attempts = attempts - 1, retry_at = ${retryAt} WHERE id = ${task.id}`;
      await sql`UPDATE agents SET status = 'waiting_capacity', current_task_id = NULL, updated_at = now() WHERE id = ${agentId}`;
      await logEvent(sql, { actor: agentId, type: "waiting_for_capacity", projectId: task.project_id, taskId: task.id, payload: { retryAt } });
      this.log(`${agentId}: Claude usage limit reached, retrying at ${retryAt.toISOString()}`);
      return;
    }

    return this.retryOrFail(task, agentId, outcome.error ?? outcome.status, true);
  }

  private async retryOrFail(task: Record<string, any>, agentId: AgentId, reason: string, isError: boolean) {
    const sql = this.sql;
    if (task.attempts < this.cfg.maxAttempts) {
      const retryAt = new Date(Date.now() + 60_000 * task.attempts);
      await sql`UPDATE tasks SET status = 'pending', retry_at = ${retryAt}, error = ${reason} WHERE id = ${task.id}`;
      await logEvent(sql, { actor: agentId, type: "task_retry", projectId: task.project_id, taskId: task.id, payload: { reason: reason.slice(0, 300) } });
      this.log(`${agentId}: ${reason.slice(0, 200)}; will retry`);
      return this.setIdle(agentId, isError);
    }
    await sql`UPDATE tasks SET status = 'failed', error = ${reason}, finished_at = now() WHERE id = ${task.id}`;
    await logEvent(sql, { actor: agentId, type: "task_failed", projectId: task.project_id, taskId: task.id, payload: { reason: reason.slice(0, 300) } });
    this.log(`${agentId}: task ${task.id} failed: ${reason.slice(0, 200)}`);
    // Escalate up the hierarchy.
    const to = agentId === "ceo" ? "owner" : agentId === "team_leader" ? "ceo" : "team_leader";
    await sendMessage(sql, {
      from: "system", to, kind: "escalation", projectId: task.project_id ?? null,
      body: `${ACTOR_NAMES[agentId]} could not complete a ${task.kind} task after ${task.attempts} attempts. Reason: ${reason.slice(0, 500)}`,
    });
    if (task.kind === "inbox") {
      // Don't retry the same messages forever.
      await sql`UPDATE agents SET last_read_message_id = (SELECT coalesce(max(id), 0) FROM messages WHERE recipient = ${agentId}) WHERE id = ${agentId}`;
    }
    return this.setIdle(agentId, true);
  }

  private async setIdle(agentId: string, error = false) {
    await this.sql`UPDATE agents SET status = ${error ? "error" : "idle"}, current_task_id = NULL, updated_at = now() WHERE id = ${agentId}`;
  }

  // ---------------------------------------------------------------------------
  // Prompts
  // ---------------------------------------------------------------------------
  private async buildPrompt(task: Record<string, any>, agentId: AgentId, lastRead: number) {
    const sql = this.sql;
    if (task.kind === "inbox") {
      const msgs = await sql`
        SELECT m.*, p.title AS project_title FROM messages m LEFT JOIN projects p ON p.id = m.project_id
        WHERE m.recipient = ${agentId} AND m.id > ${lastRead}
          AND NOT (${agentId !== "ceo" && agentId !== "team_leader"} AND m.kind IN ${sql(SPECIALIST_TASK_MESSAGE_KINDS)})
        ORDER BY m.id LIMIT 30`;
      if (!msgs.length) return { prompt: "", readUpTo: null, readFrom: null };
      const lines = msgs.map((m) => {
        const from = m.sender === "owner" ? "Owner" : m.sender === "system" ? "System" : ACTOR_NAMES[m.sender] ?? m.sender;
        const proj = m.project_id ? ` [project "${m.project_title}", id ${m.project_id}]` : "";
        return `--- Message #${m.id} from ${from} (${m.kind})${proj} at ${new Date(m.created_at).toISOString()}\n${m.body}`;
      });
      const note = agentId === "ceo"
        ? "Messages of kind 'system' from the Owner are the decision log of the owner's approval screen: they are for your information; only reply if it is useful."
        : "";
      return {
        prompt: `You have ${msgs.length} new message(s). Handle them now using your tools.\n${note}\n\n${lines.join("\n\n")}`,
        readUpTo: Number(msgs[msgs.length - 1].id),
        readFrom: Number(msgs[0].id),
      };
    }

    let project = "";
    if (task.project_id) {
      const [p] = await sql`
        SELECT p.id, p.title, p.status, b.name, b.category, b.city, b.postal_code, b.address, b.maps_url, b.phone,
               b.email, b.opening_hours, b.rating AS google_rating, b.review_count AS google_review_count,
               b.listed_website AS website_shown_on_google, b.owner_notes
        FROM projects p JOIN businesses b ON b.id = p.business_id WHERE p.id = ${task.project_id}`;
      project = `\n\nBusiness data posted by the owner:\n${JSON.stringify(p, null, 1)}`;
    }
    const retry = task.attempts > 1 ? `\n\nNote: attempt ${task.attempts}. Earlier attempt problem: ${task.error ?? "unknown"}` : "";
    return {
      prompt: `Your task ${task.id} (kind: ${task.kind}).\n\nInstructions from the Team Leader:\n${task.instructions ?? "(none)"}${project}${retry}`,
      readUpTo: null,
      readFrom: null,
    };
  }
}

function describeInput(tool: string, input: unknown): string | undefined {
  const i = (input ?? {}) as Record<string, unknown>;
  if (tool === "WebSearch" && typeof i.query === "string") return i.query.slice(0, 200);
  if (tool === "WebFetch" && typeof i.url === "string") return i.url.slice(0, 300);
  if (typeof i.to === "string") return `to ${i.to}`;
  if (typeof i.agent === "string") return `to ${i.agent}`;
  return undefined;
}
