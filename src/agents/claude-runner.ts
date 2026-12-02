// Starts one Claude Code process (headless, `claude -p`) for one agent task and
// reads its live JSON output.
import { spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import type { AgentId } from "./roster";
import { BUILTIN_TOOLS } from "./roster";

export type RunOutcome = {
  status: "succeeded" | "failed" | "limited" | "timed_out";
  finalText: string | null;
  error: string | null;
  numTurns: number | null;
  durationMs: number | null;
  usage: unknown;
};

export type ToolCallInfo = { tool: string; input: unknown };

export type RunOptions = {
  agentId: AgentId;
  model: string;
  systemPrompt: string;
  prompt: string;
  taskId: string;
  databaseUrl: string;
  timeoutMs: number;
  onToolCall?: (call: ToolCallInfo) => void;
  onText?: (text: string) => void;
};

const LIMIT_PATTERN = /usage limit|rate.?limit|limit reached|hit your limit|too many requests|\b429\b|overloaded|quota/i;

export function claudeBinary() {
  return process.env.CLAUDE_BIN || "claude";
}

export function buildArgs(o: Pick<RunOptions, "agentId" | "model" | "systemPrompt" | "prompt" | "taskId" | "databaseUrl">) {
  const serverScript = path.join(process.cwd(), "src", "agents", "mcp-server.ts");
  const mcpConfig = {
    mcpServers: {
      agency: {
        command: process.execPath,
        args: ["--import", "tsx", serverScript],
        env: { AGENT_ID: o.agentId, TASK_ID: o.taskId, DATABASE_URL: o.databaseUrl },
      },
    },
  };
  const builtins = BUILTIN_TOOLS[o.agentId];
  return [
    "-p", o.prompt,
    "--output-format", "stream-json",
    "--verbose",
    "--model", o.model,
    "--system-prompt", o.systemPrompt,
    // Only these built-in tools exist for this agent (no shell, no file access).
    "--tools", builtins.join(","),
    "--mcp-config", JSON.stringify(mcpConfig),
    "--strict-mcp-config",
    // Pre-approve exactly the allowed tools; anything else is refused without asking.
    "--allowedTools", ["mcp__agency", ...builtins].join(","),
    "--permission-mode", "dontAsk",
    "--no-session-persistence",
  ];
}

/** Environment for the child process: uses the owner's subscription token, never a stray API key. */
/** Removes spaces, line breaks and quotes that easily sneak in when pasting the token into .env. */
export function cleanToken(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  return raw.replace(/\s+/g, "").replace(/^["']+|["']+$/g, "");
}

export function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const token = cleanToken(env.CLAUDE_CODE_OAUTH_TOKEN);
  if (token) {
    env.CLAUDE_CODE_OAUTH_TOKEN = token;
    delete env.ANTHROPIC_API_KEY;
  }
  return env;
}

export function runClaude(o: RunOptions): Promise<RunOutcome> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(claudeBinary(), buildArgs(o), {
      env: childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      cwd: process.cwd(),
    });
    let result: Record<string, any> | null = null;
    let stderr = "";
    let lastText: string | null = null;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    }, o.timeoutMs);

    createInterface({ input: child.stdout }).on("line", (line) => {
      let msg: Record<string, any>;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.type === "assistant" && Array.isArray(msg.message?.content)) {
        for (const block of msg.message.content) {
          if (block.type === "tool_use") o.onToolCall?.({ tool: block.name, input: block.input });
          if (block.type === "text" && block.text?.trim()) { lastText = block.text; o.onText?.(block.text); }
        }
      } else if (msg.type === "result") {
        result = msg;
      }
    });
    child.stderr.on("data", (d) => { stderr = (stderr + d.toString()).slice(-4000); });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ status: "failed", finalText: null, error: `Could not start Claude Code: ${err.message}`,
        numTurns: null, durationMs: Date.now() - started, usage: null });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      const r = result as Record<string, any> | null;
      const base = {
        finalText: (r?.result as string) ?? lastText,
        numTurns: (r?.num_turns as number) ?? null,
        durationMs: (r?.duration_ms as number) ?? Date.now() - started,
        usage: r?.usage ?? null,
      };
      if (timedOut) return resolve({ ...base, status: "timed_out", error: `Stopped after ${Math.round(o.timeoutMs / 60000)} minutes` });
      const errorText = r?.is_error ? String(r?.result ?? r?.subtype ?? "error") : code !== 0 ? stderr || `exit code ${code}` : null;
      if (errorText) {
        const limited = LIMIT_PATTERN.test(errorText) || LIMIT_PATTERN.test(stderr);
        return resolve({ ...base, status: limited ? "limited" : "failed", error: errorText.slice(0, 2000) });
      }
      resolve({ ...base, status: "succeeded", error: null });
    });
  });
}

/** Maps a tool call to what the character in the office should be doing. */
export function activityFor(tool: string): string {
  const t = tool.replace(/^mcp__agency__/, "");
  if (t === "WebSearch") return "searching";
  if (t === "preview_design") return "designing";
  if (t === "WebFetch" || t.startsWith("get_") || t.startsWith("list_") || t.startsWith("view_")) return "reading";
  if (["send_message", "reply_to_owner", "report_to_ceo", "delegate_to_team_leader", "assign_task", "present_for_approval"].includes(t)) return "talking";
  if (t.startsWith("submit_") || t === "review_work") return "writing";
  return "working";
}
