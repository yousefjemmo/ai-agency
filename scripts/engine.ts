// Starts the agent engine. In Docker this is the "agents" service.
import postgres from "postgres";
import { execFileSync } from "node:child_process";
import { Engine } from "../src/agents/engine";
import { spawn } from "node:child_process";
import { childEnv, claudeBinary, cleanToken } from "../src/agents/claude-runner";
import { buildProposalPdf } from "../src/agents/render";
import { deleteStored, writeStored } from "../src/lib/files";
import { engineRequest } from "../src/lib/scraper";

type Check = { ok: boolean; detail: string };

/** Checks the Claude sign-in for real with one tiny request (a few tokens of usage). */
async function checkSignIn(): Promise<Check> {
  if (process.env.CLAUDE_BIN) return { ok: true, detail: "Test mode" };
  const token = cleanToken(process.env.CLAUDE_CODE_OAUTH_TOKEN);
  if (!token && !process.env.ANTHROPIC_API_KEY) {
    return { ok: false, detail: "CLAUDE_CODE_OAUTH_TOKEN is missing in .env (see README step 7)" };
  }
  if (token && !token.startsWith("sk-ant-oat")) {
    return { ok: false, detail: "The token in .env does not look right (it should start with sk-ant-oat). Run claude setup-token again and paste the whole token." };
  }
  const out = await new Promise<string>((resolve) => {
    const child = spawn(claudeBinary(),
      ["-p", "Reply with the single word OK.", "--model", "haiku", "--tools", "", "--output-format", "json", "--no-session-persistence"],
      { env: childEnv(), stdio: ["ignore", "pipe", "pipe"] });
    let text = "";
    child.stdout.on("data", (d) => { text += d; });
    child.stderr.on("data", (d) => { text += d; });
    const timer = setTimeout(() => { text += "\n__TIMEOUT__"; child.kill("SIGKILL"); }, 60_000);
    child.on("close", () => { clearTimeout(timer); resolve(text); });
    child.on("error", (e) => { clearTimeout(timer); resolve(String(e)); });
  });
  if (/401|invalid bearer|authenticat|invalid.*token|unauthori/i.test(out) && !/"is_error":\s*false/.test(out)) {
    return {
      ok: false,
      detail: "Claude rejected the token (401). Create a new one with `claude setup-token`, paste the WHOLE token into .env on one line, then run `docker compose up -d`.",
    };
  }
  if (/"is_error":\s*false/.test(out)) {
    return { ok: true, detail: `Signed in: Claude answered a test message${token ? " (subscription token)" : " (API key)"}` };
  }
  if (/limit/i.test(out)) return { ok: true, detail: "Token accepted, but your Claude usage limit is reached right now" };
  if (out.includes("__TIMEOUT__")) {
    return {
      ok: false,
      detail: "Claude did not answer a test message within 60 seconds. Usually the token is wrong or incomplete: create a new one with `claude setup-token` and paste the WHOLE token into .env. Also check your internet connection.",
    };
  }
  return { ok: false, detail: `Could not verify the sign-in: ${out.replace(/\s+/g, " ").slice(0, 200)}` };
}

/** Start-up self-checks, shown on the Settings page (System status). */
async function selfChecks(claudeVersion: string): Promise<Record<string, Check>> {
  const checks: Record<string, Check> = {
    claude: { ok: true, detail: `Claude Code ${claudeVersion}` },
    sign_in: await checkSignIn(),
  };
  if (process.env.SCRAPER_URL) {
    try {
      const r = await engineRequest("GET", "/api/v1/jobs", undefined, 10_000);
      checks.scraper = r.status === 200
        ? { ok: true, detail: "Google Maps scraper answers (used by the Searcher)" }
        : { ok: false, detail: `Google Maps scraper answered with error ${r.status}` };
    } catch (e) {
      checks.scraper = { ok: false, detail: `Google Maps scraper not reachable: ${(e as Error).message}. The Searcher cannot work; everything else does.` };
    }
  }
  try {
    const rel = `projects/00000000-0000-0000-0000-000000000000/selfcheck.txt`;
    await writeStored(rel, "ok");
    await deleteStored(rel);
    checks.storage = { ok: true, detail: "Photo/PDF storage is writable" };
  } catch (e) {
    checks.storage = { ok: false, detail: `Storage not writable: ${(e as Error).message}` };
  }
  try {
    const px = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
    const pdf = await buildProposalPdf({
      agency: { agencyName: "Test", logoText: "T", email: "", phone: "", website: "" }, businessName: "Test", city: null, version: 1,
      desktop: px, desktopHeight: 1, mobile: px, mobileHeight: 1,
    });
    checks.browser = { ok: pdf.subarray(0, 5).toString() === "%PDF-", detail: "PDF rendering works" };
  } catch (e) {
    checks.browser = { ok: false, detail: `PDF browser not working: ${(e as Error).message.slice(0, 200)}` };
  }
  return checks;
}

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");

  let claudeVersion = "";
  try {
    claudeVersion = execFileSync(claudeBinary(), ["--version"], { encoding: "utf8" }).trim();
    console.log(`using Claude Code ${claudeVersion}`);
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
    version: "1.0",
  });
  await engine.start();
  const checks = await selfChecks(claudeVersion);
  for (const [k, c] of Object.entries(checks)) console.log(`check ${k}: ${c.ok ? "OK" : "PROBLEM"} – ${c.detail}`);
  await sql`UPDATE engine_status SET checks = ${sql.json(checks as never)} WHERE id = 1`;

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
