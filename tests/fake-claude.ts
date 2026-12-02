// Test stand-in for the `claude` command. It does NOT use AI: it follows a fixed
// script per agent, but talks to the REAL agency tool server and database, and
// prints the same stream-json format as Claude Code. This tests the engine,
// permissions, hierarchy and data flow without spending subscription usage.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { appendFileSync } from "node:fs";

const argv = process.argv.slice(2);
const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
if (argv[0] === "--version") { console.log("0.0.0 (fake)"); process.exit(0); }

const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const prompt = arg("-p") ?? "";
const mcp = JSON.parse(arg("--mcp-config") ?? "{}").mcpServers.agency;
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ agent: mcp.env.AGENT_ID, argv }) + "\n");

async function main() {
  const mode = process.env.FAKE_MODE ?? "normal";
  if (mode === "limit") {
    out({ type: "result", subtype: "error", is_error: true, result: "Claude AI usage limit reached|1700000000" });
    process.exit(1);
  }
  if (mode === "fail") {
    out({ type: "result", subtype: "error_during_execution", is_error: true, result: "Something broke" });
    process.exit(1);
  }

  const client = new Client({ name: "fake", version: "0" });
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env, ...mcp.env } as Record<string, string> }));
  const tools = (await client.listTools()).tools.map((t) => t.name);
  let turns = 0;
  const call = async (name: string, args: Record<string, unknown>) => {
    turns++;
    out({ type: "assistant", message: { content: [{ type: "tool_use", name: `mcp__agency__${name}`, input: args }] } });
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]?.text ?? "";
    if (r.isError) throw new Error(`${name}: ${text}`);
    return text;
  };
  const fakeBuiltin = (name: string, input: Record<string, unknown>) => {
    turns++;
    out({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  };
  const uuids = (s: string) => [...s.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)].map((m) => m[0]);

  out({ type: "system", subtype: "init", tools });
  const agent = mcp.env.AGENT_ID as string;

  const blocks = prompt.split("--- Message #").slice(1);
  if (agent === "ceo") {
    for (const b of blocks) {
      const pid = b.match(/project "[^"]*", id ([0-9a-f-]{36})/)?.[1];
      if (b.includes("New business posted") && pid) {
        await call("delegate_to_team_leader", { project_id: pid, instructions: "Research this business and verify it has no website." });
        await call("reply_to_owner", { project_id: pid, body: "Got it. The team is researching this business now." });
      } else if (b.includes("(report)") && pid) {
        await call("reply_to_owner", { project_id: pid, body: "Research finished: no own website found. Recommendation: continue." });
      } else if (b.includes("(escalation)")) {
        await call("reply_to_owner", { body: "A task failed; I am looking into it." });
      } else if (b.includes("(chat)")) {
        await call("reply_to_owner", { body: "Hello! How can I help?" });
      }
    }
  } else if (agent === "team_leader") {
    for (const b of blocks) {
      const pid = b.match(/project "[^"]*", id ([0-9a-f-]{36})/)?.[1];
      if (b.includes("(assignment)") && pid) {
        await call("assign_task", { agent: "researcher", project_id: pid, kind: "research", instructions: "Find out whether this business has a website, and build a profile." });
      } else if (b.includes("ready for your review") && pid) {
        const taskId = b.match(/Task ([0-9a-f-]{36}) is ready/)?.[1];
        await call("get_deliverable", { project_id: pid, kind: "research_report" });
        if (process.env.FAKE_TL_REVISE === "1" && !b.includes("v2")) {
          await call("review_work", { task_id: taskId, verdict: "revise", feedback: "Please also check Instagram." });
        } else {
          await call("review_work", { task_id: taskId, verdict: "accept" });
          await call("report_to_ceo", { project_id: pid, summary: "Research accepted. The business has no own website; only a Google Maps entry and a Facebook page." });
        }
      }
    }
  } else if (agent === "researcher") {
    if (process.env.FAKE_RESEARCHER_TRY_OWNER === "1") {
      await call("reply_to_owner", { body: "hi owner" }); // must fail: not allowed
    }
    if (process.env.FAKE_RESEARCHER_SKIP_SUBMIT !== "1") {
      fakeBuiltin("WebSearch", { query: "test business website" });
      fakeBuiltin("WebFetch", { url: "https://example.com/listing" });
      await call("log_progress", { note: "Checked directories" });
      await call("submit_research_report", {
        report: "Profile: ".padEnd(260, "x"),
        website_status: "none",
        sources: ["https://example.com/listing"],
      });
    }
  }

  out({ type: "result", subtype: "success", is_error: false, result: `done (${uuids(prompt).length} ids seen)`, num_turns: turns, duration_ms: 5 });
  await client.close();
}

main().catch((e) => {
  out({ type: "result", subtype: "error_during_execution", is_error: true, result: String(e.message ?? e) });
  process.exit(1);
});
