// Starts the agent engine. In Docker this is the "agents" service.
import postgres from "postgres";
import { execFileSync } from "node:child_process";
import { Engine } from "../src/agents/engine";
import { claudeBinary } from "../src/agents/claude-runner";

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");

  try {
    const v = execFileSync(claudeBinary(), ["--version"], { encoding: "utf8" }).trim();
    console.log(`using Claude Code ${v}`);
  } catch {
    throw new Error("Claude Code is not installed (the 'claude' command was not found).");
  }
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN && !process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_BIN) {
    console.warn("WARNING: CLAUDE_CODE_OAUTH_TOKEN is not set. Run `docker compose run --rm agents claude setup-token` and put the token in .env.");
  }

  const sql = postgres(databaseUrl, { max: 5, onnotice: () => {} });
  const engine = new Engine(sql, {
    databaseUrl,
    maxParallel: num(process.env.AGENT_MAX_PARALLEL, 1),
    runTimeoutMs: num(process.env.AGENT_RUN_TIMEOUT_MINUTES, 20) * 60_000,
    maxRunsPerAgentPerHour: num(process.env.AGENT_MAX_RUNS_PER_HOUR, 20),
    limitBackoffMs: num(process.env.AGENT_LIMIT_BACKOFF_MINUTES, 15) * 60_000,
    maxAttempts: num(process.env.AGENT_MAX_ATTEMPTS, 3),
    modelOverride: process.env.AGENT_MODEL_OVERRIDE || undefined,
    version: "phase-2",
  });
  await engine.start();

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log("stopping: waiting for running agents to finish…");
    await engine.stop();
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  const pollMs = num(process.env.AGENT_POLL_SECONDS, 3) * 1000;
  let lastBeat = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastBeat > 15_000) { await engine.heartbeat(); lastBeat = Date.now(); }
      await engine.tick();
    } catch (e) {
      console.error("engine error:", e);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
