import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import path from "node:path";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { freshDb } from "./helpers";
import { Engine, type EngineConfig } from "@/agents/engine";
import { businessInputSchema, createBusinessWithProject } from "@/lib/businesses";
import { sendMessage } from "@/lib/messages";
import { runTool } from "@/agents/tools";

let ctx: Awaited<ReturnType<typeof freshDb>>;
let dbUrl: string;
const logFile = path.join(mkdtempSync(path.join(tmpdir(), "fakeclaude-")), "calls.jsonl");

beforeAll(async () => {
  ctx = await freshDb();
  dbUrl = ctx.url;
  process.env.CLAUDE_BIN = path.join(__dirname, "fake-claude.sh");
  process.env.FAKE_CLAUDE_LOG = logFile;
}, 60_000);
afterAll(async () => { await ctx?.drop(); });
beforeEach(() => {
  delete process.env.FAKE_MODE;
  delete process.env.FAKE_TL_REVISE;
  delete process.env.FAKE_RESEARCHER_TRY_OWNER;
  delete process.env.FAKE_RESEARCHER_SKIP_SUBMIT;
});

function engine(over: Partial<EngineConfig> = {}) {
  return new Engine(ctx.sql, {
    databaseUrl: dbUrl, maxParallel: 1, runTimeoutMs: 60_000, maxRunsPerAgentPerHour: 100,
    limitBackoffMs: 15 * 60_000, maxAttempts: 3, version: "test", ...over,
  }, () => {});
}

/** Runs the engine until there is nothing left to do. */
async function drain(e: Engine, max = 25) {
  for (let i = 0; i < max; i++) {
    const n = await e.tick();
    await e.idle();
    if (n === 0) return i;
  }
  throw new Error("engine did not settle");
}

async function newProject(name: string) {
  const r = await createBusinessWithProject(ctx.sql, businessInputSchema.parse({ name, city: "Essen", postalCode: "45127" }));
  if (!r.ok) throw new Error("setup");
  return r.projectId;
}

describe("agent engine (with scripted stand-in for Claude Code)", () => {
  it("runs owner → CEO → Team Leader → Researcher → Team Leader → CEO → owner", async () => {
    const e = engine();
    await e.start();
    const pid = await newProject("Döner Palast");
    await drain(e);

    const owner = await ctx.sql`SELECT body FROM messages WHERE sender = 'ceo' AND recipient = 'owner' AND project_id = ${pid} ORDER BY id`;
    expect(owner.map((m) => m.body)).toEqual([
      "Got it. The team is researching this business now.",
      "Research finished: no own website found. Recommendation: continue.",
    ]);
    const [biz] = await ctx.sql`SELECT website_status FROM businesses b JOIN projects p ON p.business_id = b.id WHERE p.id = ${pid}`;
    expect(biz.website_status).toBe("none");
    const [d] = await ctx.sql`SELECT version, created_by FROM deliverables WHERE project_id = ${pid} AND kind = 'research_report'`;
    expect(d).toMatchObject({ version: 1, created_by: "researcher" });
    const tasks = await ctx.sql`SELECT agent_id, kind, status FROM tasks WHERE project_id = ${pid}`;
    expect(tasks).toEqual([{ agent_id: "researcher", kind: "research", status: "completed" }]);
    const [p] = await ctx.sql`SELECT status FROM projects WHERE id = ${pid}`;
    expect(p.status).toBe("in_progress");

    // The office gets real activity: web search and reading were recorded.
    const acts = await ctx.sql`SELECT payload->>'activity' AS a FROM events WHERE type = 'tool_call' AND actor = 'researcher' AND project_id = ${pid}`;
    expect(acts.map((r) => r.a)).toEqual(expect.arrayContaining(["searching", "reading", "writing"]));
    const runs = await ctx.sql`SELECT agent_id, status FROM agent_runs ORDER BY id`;
    expect(runs.every((r) => r.status === "succeeded")).toBe(true);
    expect(runs.map((r) => r.agent_id)).toEqual(["ceo", "team_leader", "researcher", "team_leader", "ceo"]);
    const agents = await ctx.sql`SELECT status FROM agents WHERE active`;
    expect(agents.every((a) => a.status === "idle")).toBe(true);
  }, 120_000);

  it("gives each agent only its own tools", async () => {
    const calls = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const argsFor = (agent: string) => calls.find((c) => c.agent === agent).argv as string[];
    const flag = (argv: string[], f: string) => argv[argv.indexOf(f) + 1];
    expect(flag(argsFor("ceo"), "--tools")).toBe("");
    expect(flag(argsFor("researcher"), "--tools")).toBe("WebSearch,WebFetch");
    expect(flag(argsFor("researcher"), "--permission-mode")).toBe("dontAsk");
    expect(argsFor("ceo")).toContain("--strict-mcp-config");

    await expect(runTool({ sql: ctx.sql, agentId: "researcher", taskId: null }, "reply_to_owner", { body: "hi" }))
      .rejects.toThrow(/not allowed/);
    await expect(runTool({ sql: ctx.sql, agentId: "team_leader", taskId: null }, "send_message", { to: "owner", body: "hi" }))
      .rejects.toThrow(/may not message/);
    await expect(runTool({ sql: ctx.sql, agentId: "ceo", taskId: null }, "send_message", { to: "researcher", body: "hi" }))
      .rejects.toThrow(/may not message/);
    const pid = await newProject("Not Hired Yet Test");
    await expect(runTool({ sql: ctx.sql, agentId: "team_leader", taskId: null }, "assign_task",
      { agent: "web_designer", project_id: pid, kind: "design", instructions: "Design something nice" }))
      .rejects.toThrow(/cannot receive|not hired/);
  });

  it("handles a revision request from the Team Leader", async () => {
    process.env.FAKE_TL_REVISE = "1";
    const e = engine();
    const pid = await newProject("Kiosk Revision");
    await drain(e);
    const tasks = await ctx.sql`SELECT status, parent_task_id FROM tasks WHERE project_id = ${pid} ORDER BY created_at`;
    expect(tasks.length).toBe(2);
    expect(tasks[1].parent_task_id).not.toBeNull();
    const versions = await ctx.sql`SELECT version FROM deliverables WHERE project_id = ${pid} ORDER BY version`;
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    const corr = await ctx.sql`SELECT count(*)::int AS n FROM messages WHERE kind = 'correction_request' AND project_id = ${pid}`;
    expect(corr[0].n).toBe(1);
  }, 120_000);

  it("waits when the Claude usage limit is reached, without using up attempts", async () => {
    process.env.FAKE_MODE = "limit";
    const e = engine();
    await sendMessage(ctx.sql, { from: "owner", to: "ceo", body: "Hello CEO" });
    await e.tick();
    await e.idle();
    const [t] = await ctx.sql`SELECT status, attempts, retry_at FROM tasks WHERE agent_id = 'ceo' AND kind = 'inbox' ORDER BY created_at DESC LIMIT 1`;
    expect(t.status).toBe("pending");
    expect(t.attempts).toBe(0);
    expect(new Date(t.retry_at).getTime()).toBeGreaterThan(Date.now() + 10 * 60_000);
    const [a] = await ctx.sql`SELECT status FROM agents WHERE id = 'ceo'`;
    expect(a.status).toBe("waiting_capacity");
    expect(await e.tick()).toBe(0); // nothing runs before retry_at

    // Capacity is back.
    delete process.env.FAKE_MODE;
    await ctx.sql`UPDATE tasks SET retry_at = now() WHERE id IN (SELECT id FROM tasks WHERE status = 'pending')`;
    await drain(e);
    const [reply] = await ctx.sql`SELECT body FROM messages WHERE sender = 'ceo' AND recipient = 'owner' ORDER BY id DESC LIMIT 1`;
    expect(reply.body).toBe("Hello! How can I help?");
  }, 120_000);

  it("retries failures and escalates up the hierarchy", async () => {
    process.env.FAKE_RESEARCHER_SKIP_SUBMIT = "1";
    const e = engine({ maxAttempts: 2 });
    const pid = await newProject("Escalation Test");
    for (let i = 0; i < 10; i++) {
      await ctx.sql`UPDATE tasks SET retry_at = now() WHERE status = 'pending' AND retry_at IS NOT NULL`;
      await e.tick();
      await e.idle();
    }
    const [t] = await ctx.sql`SELECT status, attempts, error FROM tasks WHERE project_id = ${pid} AND kind = 'research'`;
    expect(t).toMatchObject({ status: "failed", attempts: 2 });
    expect(t.error).toMatch(/without submitting/);
    const esc = await ctx.sql`SELECT recipient FROM messages WHERE sender = 'system' AND kind = 'escalation' AND project_id = ${pid}`;
    expect(esc.map((m) => m.recipient)).toEqual(["team_leader"]);
  }, 120_000);

  it("recovers tasks that were running when the engine stopped", async () => {
    const pid = await newProject("Crash Test");
    const [t] = await ctx.sql`
      INSERT INTO tasks (project_id, agent_id, assigned_by, kind, status, instructions)
      VALUES (${pid}, 'researcher', 'team_leader', 'research', 'in_progress', 'x') RETURNING id`;
    await engine().start();
    const [r] = await ctx.sql`SELECT status FROM tasks WHERE id = ${t.id}`;
    expect(r.status).toBe("pending");
  });
});
