// The agency tools. Agents can only change company data through these
// functions, and every function checks who is calling.
import { z } from "zod";
import type { Sql } from "@/lib/db";
import { canMessage, type Party } from "@/lib/hierarchy";
import { logEvent } from "@/lib/events";
import { sendMessage } from "@/lib/messages";
import { AGENCY_TOOLS, ASSIGNABLE_KINDS, isAgentId, type AgentId } from "./roster";

export class ToolError extends Error {}

export type ToolContext = { sql: Sql; agentId: AgentId; taskId: string | null };

const uuid = z.string().uuid();
const MAX_REVISIONS = 2;

// ---------------------------------------------------------------------------
// Tool definitions (input schemas + descriptions). The MCP server registers
// only the ones the calling agent is allowed to use.
// ---------------------------------------------------------------------------
export const TOOL_DEFS = {
  get_project: {
    description: "Get a project: business details, status, deliverables and open tasks.",
    input: { project_id: uuid },
  },
  list_projects: {
    description: "List projects, newest first. Optionally filter by status.",
    input: {
      status: z.enum(["pending", "assigned", "in_progress", "under_review", "completed",
        "awaiting_owner_approval", "approved", "rejected"]).optional(),
    },
  },
  get_deliverable: {
    description: "Read a deliverable (newest version unless a version is given).",
    input: {
      project_id: uuid,
      kind: z.enum(["research_report", "design_brief", "design_pdf", "pitch_text", "pricing_note"]),
      version: z.number().int().positive().optional(),
    },
  },
  send_message: {
    description: "Send a message to a colleague you are allowed to talk to (follows the company hierarchy).",
    input: {
      to: z.string(),
      body: z.string().min(1).max(4000),
      project_id: uuid.optional(),
      kind: z.enum(["chat", "progress", "escalation", "meeting"]).optional(),
    },
  },
  log_progress: {
    description: "Record a short progress note for the activity log (e.g. 'Checking Facebook page').",
    input: { note: z.string().min(1).max(300) },
  },
  reply_to_owner: {
    description: "CEO only: send a message to the owner.",
    input: { body: z.string().min(1).max(4000), project_id: uuid.optional() },
  },
  delegate_to_team_leader: {
    description: "CEO only: hand a project to the Team Leader with instructions.",
    input: { project_id: uuid, instructions: z.string().min(10).max(4000) },
  },
  assign_task: {
    description: "Team Leader only: assign a task to a specialist. Available now: agent 'researcher', kind 'research'.",
    input: {
      agent: z.string(),
      project_id: uuid,
      kind: z.string(),
      instructions: z.string().min(10).max(4000),
    },
  },
  list_project_tasks: {
    description: "Team Leader only: list all tasks of a project with their status.",
    input: { project_id: uuid },
  },
  review_work: {
    description: "Team Leader only: accept a specialist's submitted task, or send it back for revision with specific feedback.",
    input: {
      task_id: uuid,
      verdict: z.enum(["accept", "revise"]),
      feedback: z.string().max(4000).optional(),
    },
  },
  report_to_ceo: {
    description: "Team Leader only: send the CEO a consolidated report about a project.",
    input: { project_id: uuid, summary: z.string().min(20).max(6000) },
  },
  submit_research_report: {
    description: "Researcher only: submit the research report for your current task. Ends the task.",
    input: {
      report: z.string().min(200).max(30000),
      website_status: z.enum(["none", "has_website", "unclear"]),
      website_url: z.string().url().optional(),
      sources: z.array(z.string().url()).min(1).max(50),
    },
  },
} as const;

export type ToolName = keyof typeof TOOL_DEFS;

export function allowedTools(agent: AgentId): ToolName[] {
  return AGENCY_TOOLS[agent].filter((t): t is ToolName => t in TOOL_DEFS);
}

// ---------------------------------------------------------------------------
// Implementations
// ---------------------------------------------------------------------------
type Args = Record<string, unknown>;

export async function runTool(ctx: ToolContext, name: string, rawArgs: Args): Promise<unknown> {
  if (!(name in TOOL_DEFS)) throw new ToolError(`Unknown tool ${name}`);
  const tool = name as ToolName;
  if (!allowedTools(ctx.agentId).includes(tool)) {
    await logEvent(ctx.sql, { actor: ctx.agentId, type: "tool_denied", taskId: ctx.taskId, payload: { tool } });
    throw new ToolError(`${ctx.agentId} is not allowed to use ${tool}`);
  }
  const args = z.object(TOOL_DEFS[tool].input as z.ZodRawShape).parse(rawArgs) as Args;
  const fn = IMPL[tool] as (ctx: ToolContext, a: Args) => Promise<unknown>;
  return fn(ctx, args);
}

async function projectExists(sql: Sql, id: string) {
  const [p] = await sql`SELECT id, status, title FROM projects WHERE id = ${id}`;
  if (!p) throw new ToolError(`Project ${id} not found`);
  return p;
}

async function setProjectStatus(sql: Sql, projectId: string, status: string, onlyFrom: string[]) {
  await sql`UPDATE projects SET status = ${status}, updated_at = now()
            WHERE id = ${projectId} AND status IN ${sql(onlyFrom)}`;
}

async function currentTask(ctx: ToolContext) {
  if (!ctx.taskId) throw new ToolError("This tool can only be used while working on an assigned task.");
  const [t] = await ctx.sql`SELECT * FROM tasks WHERE id = ${ctx.taskId}`;
  if (!t || t.agent_id !== ctx.agentId) throw new ToolError("Task not found for this agent.");
  return t;
}

const IMPL: { [K in ToolName]: (ctx: ToolContext, a: any) => Promise<unknown> } = {
  async get_project({ sql }, { project_id }) {
    const [p] = await sql`
      SELECT p.id, p.title, p.status, p.created_at, b.name, b.category, b.city, b.postal_code, b.address,
             b.maps_url, b.phone, b.email, b.opening_hours, b.rating, b.review_count, b.website_status,
             b.website_url, b.owner_notes, b.research_notes
      FROM projects p JOIN businesses b ON b.id = p.business_id WHERE p.id = ${project_id}`;
    if (!p) throw new ToolError(`Project ${project_id} not found`);
    const deliverables = await sql`
      SELECT kind, max(version)::int AS latest_version FROM deliverables WHERE project_id = ${project_id} GROUP BY kind`;
    const tasks = await sql`
      SELECT id, agent_id, kind, status, created_at FROM tasks
      WHERE project_id = ${project_id} AND kind <> 'inbox' ORDER BY created_at`;
    const gates = await sql`
      SELECT gate, decision, comment, decided_at FROM approval_decisions WHERE project_id = ${project_id} ORDER BY id`;
    return { project: p, deliverables, tasks, owner_decisions: gates };
  },

  async list_projects({ sql }, { status }) {
    return sql`
      SELECT p.id, p.title, p.status, b.category, b.website_status, p.updated_at
      FROM projects p JOIN businesses b ON b.id = p.business_id
      WHERE ${status ? sql`p.status = ${status}` : sql`true`}
      ORDER BY p.created_at DESC LIMIT 50`;
  },

  async get_deliverable({ sql }, { project_id, kind, version }) {
    const [d] = await sql`
      SELECT kind, version, content, file_path, created_by, created_at FROM deliverables
      WHERE project_id = ${project_id} AND kind = ${kind}
        AND ${version ? sql`version = ${version}` : sql`true`}
      ORDER BY version DESC LIMIT 1`;
    if (!d) throw new ToolError(`No ${kind} for this project yet`);
    return d;
  },

  async send_message(ctx, { to, body, project_id, kind }) {
    if (!canMessage(ctx.agentId as Party, to as Party)) {
      throw new ToolError(`${ctx.agentId} may not message ${to}. Follow the hierarchy.`);
    }
    if (to === "owner") throw new ToolError("Use reply_to_owner.");
    if (project_id) await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: ctx.agentId, to: to as Party, body, kind: kind ?? "chat", projectId: project_id ?? null });
    await logEvent(ctx.sql, {
      actor: ctx.agentId, type: "message_sent", projectId: project_id ?? null, taskId: ctx.taskId, payload: { to },
    });
    return "sent";
  },

  async log_progress(ctx, { note }) {
    const t = ctx.taskId ? await ctx.sql`SELECT project_id FROM tasks WHERE id = ${ctx.taskId}` : [];
    await logEvent(ctx.sql, {
      actor: ctx.agentId, type: "progress", taskId: ctx.taskId, projectId: t[0]?.project_id ?? null, payload: { note },
    });
    return "logged";
  },

  async reply_to_owner(ctx, { body, project_id }) {
    if (project_id) await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: "ceo", to: "owner", body, projectId: project_id ?? null });
    await logEvent(ctx.sql, { actor: "ceo", type: "message_sent", projectId: project_id ?? null, taskId: ctx.taskId, payload: { to: "owner" } });
    return "sent to owner";
  },

  async delegate_to_team_leader(ctx, { project_id, instructions }) {
    const p = await projectExists(ctx.sql, project_id);
    if (p.status === "rejected") throw new ToolError("The owner rejected this business. Do not start work on it.");
    await sendMessage(ctx.sql, { from: "ceo", to: "team_leader", kind: "assignment", body: instructions, projectId: project_id });
    await setProjectStatus(ctx.sql, project_id, "assigned", ["pending"]);
    await logEvent(ctx.sql, { actor: "ceo", type: "delegated", projectId: project_id, taskId: ctx.taskId, payload: { to: "team_leader" } });
    return "delegated to the Team Leader";
  },

  async assign_task(ctx, { agent, project_id, kind, instructions }) {
    if (!isAgentId(agent)) throw new ToolError(`Unknown agent ${agent}`);
    const kinds = ASSIGNABLE_KINDS[agent];
    if (!kinds) throw new ToolError(`${agent} cannot receive tasks from the Team Leader.`);
    const [a] = await ctx.sql`SELECT active FROM agents WHERE id = ${agent}`;
    if (!a?.active) throw new ToolError(`${agent} is not hired yet (starts in a later build phase).`);
    if (!kinds.includes(kind)) throw new ToolError(`${agent} can do: ${kinds.join(", ")}`);
    const p = await projectExists(ctx.sql, project_id);
    if (p.status === "rejected") throw new ToolError("The owner rejected this business.");
    const open = await ctx.sql`
      SELECT id FROM tasks WHERE project_id = ${project_id} AND agent_id = ${agent} AND kind = ${kind}
        AND status IN ('pending', 'assigned', 'in_progress', 'under_review')`;
    if (open.length) throw new ToolError(`There is already an open ${kind} task (${open[0].id}).`);
    const [t] = await ctx.sql`
      INSERT INTO tasks (project_id, agent_id, assigned_by, kind, instructions, status)
      VALUES (${project_id}, ${agent}, 'team_leader', ${kind}, ${instructions}, 'pending') RETURNING id`;
    await sendMessage(ctx.sql, {
      from: "team_leader", to: agent, kind: "assignment", projectId: project_id,
      body: `New ${kind} task ${t.id}: ${instructions}`,
    });
    await setProjectStatus(ctx.sql, project_id, "in_progress", ["pending", "assigned", "under_review"]);
    await logEvent(ctx.sql, { actor: "team_leader", type: "task_assigned", projectId: project_id, taskId: t.id, payload: { agent, kind } });
    return { task_id: t.id };
  },

  async list_project_tasks({ sql }, { project_id }) {
    return sql`
      SELECT id, agent_id, kind, status, attempts, parent_task_id, result_summary, created_at, finished_at
      FROM tasks WHERE project_id = ${project_id} AND kind <> 'inbox' ORDER BY created_at`;
  },

  async review_work(ctx, { task_id, verdict, feedback }) {
    const [t] = await ctx.sql`SELECT * FROM tasks WHERE id = ${task_id}`;
    if (!t) throw new ToolError("Task not found");
    if (t.status !== "under_review") throw new ToolError(`Task is ${t.status}, not waiting for review.`);
    await ctx.sql`UPDATE tasks SET status = 'completed', finished_at = coalesce(finished_at, now()) WHERE id = ${task_id}`;
    if (verdict === "accept") {
      await logEvent(ctx.sql, { actor: "team_leader", type: "work_accepted", projectId: t.project_id, taskId: task_id });
      await setProjectStatus(ctx.sql, t.project_id, "in_progress", ["under_review"]);
      return "accepted";
    }
    if (!feedback || feedback.trim().length < 10) throw new ToolError("Give specific feedback for a revision.");
    // Count earlier revisions in this chain.
    const [{ n }] = await ctx.sql`
      WITH RECURSIVE chain AS (
        SELECT id, parent_task_id FROM tasks WHERE id = ${task_id}
        UNION ALL SELECT t.id, t.parent_task_id FROM tasks t JOIN chain c ON t.id = c.parent_task_id
      ) SELECT count(*)::int - 1 AS n FROM chain`;
    if (n >= MAX_REVISIONS) {
      throw new ToolError(`Already revised ${n} times. Accept the work or report the problem to the CEO.`);
    }
    const [nt] = await ctx.sql`
      INSERT INTO tasks (project_id, agent_id, assigned_by, kind, instructions, status, parent_task_id)
      VALUES (${t.project_id}, ${t.agent_id}, 'team_leader', ${t.kind},
              ${`${t.instructions ?? ""}\n\nREVISION REQUESTED by the Team Leader:\n${feedback}`}, 'pending', ${task_id})
      RETURNING id`;
    await sendMessage(ctx.sql, {
      from: "team_leader", to: t.agent_id, kind: "correction_request", projectId: t.project_id,
      body: `Please revise (task ${nt.id}): ${feedback}`,
    });
    await setProjectStatus(ctx.sql, t.project_id, "in_progress", ["under_review"]);
    await logEvent(ctx.sql, { actor: "team_leader", type: "revision_requested", projectId: t.project_id, taskId: nt.id, payload: { agent: t.agent_id } });
    return { new_task_id: nt.id };
  },

  async report_to_ceo(ctx, { project_id, summary }) {
    await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: "team_leader", to: "ceo", kind: "report", body: summary, projectId: project_id });
    await logEvent(ctx.sql, { actor: "team_leader", type: "reported_to_ceo", projectId: project_id, taskId: ctx.taskId });
    return "report sent to the CEO";
  },

  async submit_research_report(ctx, { report, website_status, website_url, sources }) {
    const t = await currentTask(ctx);
    if (t.kind !== "research") throw new ToolError("Your current task is not a research task.");
    if (t.status !== "in_progress") throw new ToolError("This task was already submitted.");
    if (website_status === "has_website" && !website_url) throw new ToolError("Give the website_url you found.");
    return ctx.sql.begin(async (tx) => {
      const [{ v }] = await tx`
        SELECT coalesce(max(version), 0)::int + 1 AS v FROM deliverables
        WHERE project_id = ${t.project_id} AND kind = 'research_report'`;
      const content = `${report.trim()}\n\nSources:\n${(sources as string[]).map((s) => `- ${s}`).join("\n")}`;
      await tx`
        INSERT INTO deliverables (project_id, kind, version, content, created_by)
        VALUES (${t.project_id}, 'research_report', ${v}, ${content}, 'researcher')`;
      const ws = website_status === "unclear" ? "unverified" : website_status;
      await tx`
        UPDATE businesses SET website_status = ${ws}, website_url = ${website_url ?? null},
          research_notes = ${`Research report v${v} (${new Date().toISOString().slice(0, 10)}): website ${website_status}`},
          updated_at = now()
        WHERE id = (SELECT business_id FROM projects WHERE id = ${t.project_id})`;
      const summary = `Research report v${v} submitted. Website: ${website_status}${website_url ? ` (${website_url})` : ""}.`;
      await tx`UPDATE tasks SET status = 'under_review', result_summary = ${summary}, finished_at = now() WHERE id = ${t.id}`;
      await tx`UPDATE projects SET status = 'under_review', updated_at = now()
               WHERE id = ${t.project_id} AND status IN ('in_progress', 'assigned')`;
      await sendMessage(tx, {
        from: "researcher", to: "team_leader", kind: "report", projectId: t.project_id,
        body: `${summary} Task ${t.id} is ready for your review.`,
      });
      await logEvent(tx, { actor: "researcher", type: "deliverable_submitted", projectId: t.project_id, taskId: t.id, payload: { kind: "research_report", version: v } });
      return summary;
    });
  },
};
