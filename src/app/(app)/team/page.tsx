import Link from "next/link";
import { db } from "@/lib/db";
import { agentsWithStatus } from "@/lib/engine-status";
import { ACTOR_NAMES, describeEvent, timeAgo } from "@/lib/labels";
import { AGENCY_TOOLS, BUILTIN_TOOLS, isAgentId } from "@/agents/roster";
import { AgentStatus } from "@/components/AgentStatus";
import { retryTaskAction } from "../../actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Empty, PageHeader } from "@/components/ui";

const RUN_STYLE: Record<string, string> = {
  running: "text-emerald-700",
  succeeded: "text-slate-600",
  failed: "text-red-700",
  limited: "text-amber-700",
  timed_out: "text-red-700",
};
const RUN_LABEL: Record<string, string> = {
  running: "Running", succeeded: "Done", failed: "Failed", limited: "Usage limit", timed_out: "Timed out",
};

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ agent?: string }> }) {
  const { agent: filter } = await searchParams;
  const agentFilter = filter && isAgentId(filter) ? filter : null;
  const sql = db();
  const [{ engine, agents }, runs, events, failed] = await Promise.all([
    agentsWithStatus(sql),
    sql`SELECT r.*, t.kind, t.project_id, p.title AS project_title FROM agent_runs r
        JOIN tasks t ON t.id = r.task_id LEFT JOIN projects p ON p.id = t.project_id
        WHERE ${agentFilter ? sql`r.agent_id = ${agentFilter}` : sql`true`}
        ORDER BY r.id DESC LIMIT 30`,
    sql`SELECT e.*, p.title AS project_title FROM events e LEFT JOIN projects p ON p.id = e.project_id
        WHERE e.actor NOT IN ('owner') AND ${agentFilter ? sql`e.actor = ${agentFilter}` : sql`true`}
        ORDER BY e.id DESC LIMIT 80`,
    sql`SELECT t.id, t.agent_id, t.kind, t.error, t.finished_at, t.project_id, p.title AS project_title
        FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
        WHERE t.status = 'failed' ORDER BY t.finished_at DESC LIMIT 10`,
  ]);

  return (
    <>
      <AutoRefresh />
      <PageHeader
        title="Team & logs"
        subtitle="Who is doing what, what each agent may do, and a log of every run and tool call."
      >
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${engine.online ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
          {engine.online ? `Engine running since ${timeAgo(engine.startedAt!)}` : "Engine not running"}
        </span>
      </PageHeader>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {agents.map((a) => {
          const tools = isAgentId(a.id) ? [...BUILTIN_TOOLS[a.id], ...AGENCY_TOOLS[a.id]] : [];
          return (
            <Link key={a.id} href={`/team?agent=${a.id}`}
              className={`card block p-4 hover:border-slate-300 ${agentFilter === a.id ? "ring-2 ring-brand" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium">{a.name}</div>
                <AgentStatus status={a.shown_status} />
              </div>
              <div className="mt-1 text-xs text-muted">{a.role}</div>
              {a.shown_status === "working" ? (
                <div className="mt-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-800">
                  {a.task_kind === "inbox" ? "Reading messages" : `Working on ${a.task_kind}`}
                  {a.task_project_title ? ` · ${a.task_project_title}` : ""}
                  {a.last_tool ? ` · ${describeEvent({ type: "tool_call", payload: a.last_tool as Record<string, any> })}` : ""}
                </div>
              ) : null}
              {a.active ? (
                <div className="mt-3 text-[11px] leading-relaxed text-muted">
                  <span className="font-medium text-slate-600">Model:</span> {a.model} ·{" "}
                  <span className="font-medium text-slate-600">May use:</span> {tools.join(", ")}
                </div>
              ) : null}
            </Link>
          );
        })}
      </section>
      {agentFilter ? (
        <p className="mt-3 text-sm">
          Showing logs for {ACTOR_NAMES[agentFilter]} · <Link href="/team" className="text-brand hover:underline">show everyone</Link>
        </p>
      ) : null}

      {failed.length > 0 && !agentFilter ? (
        <section className="card mt-6 border-red-200 p-5">
          <h2 className="mb-3 font-semibold text-red-800">Failed tasks</h2>
          <ul className="space-y-2 text-sm">
            {failed.map((f) => (
              <li key={f.id}>
                <span className="font-medium">{ACTOR_NAMES[f.agent_id]}</span> · {f.kind}
                {f.project_title ? <> · <Link className="text-brand hover:underline" href={`/projects/${f.project_id}`}>{f.project_title}</Link></> : null}
                <div className="text-xs text-red-700">{f.error?.slice(0, 300)}</div>
                <form action={retryTaskAction} className="mt-1">
                  <input type="hidden" name="taskId" value={f.id} />
                  <input type="hidden" name="back" value="/team" />
                  <button className="btn-secondary px-2 py-1 text-xs">Try again</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="card min-w-0 p-5">
          <h2 className="mb-3 font-semibold">Runs</h2>
          {runs.length === 0 ? <Empty>No runs yet.</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr><th className="pb-2 font-medium">When</th><th className="pb-2 font-medium">Agent</th>
                    <th className="pb-2 font-medium">Task</th><th className="pb-2 font-medium">Result</th>
                    <th className="pb-2 font-medium">Steps · time</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {runs.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap py-2 pr-2 text-xs text-muted">{timeAgo(r.started_at)}</td>
                      <td className="py-2 pr-2">{ACTOR_NAMES[r.agent_id]}</td>
                      <td className="py-2 pr-2">
                        {r.kind === "inbox" ? "messages" : r.kind}
                        {r.project_title ? <div className="text-xs text-muted">{r.project_title}</div> : null}
                        {r.error ? <div className="text-xs text-red-700">{String(r.error).slice(0, 160)}</div> : null}
                      </td>
                      <td className={`py-2 pr-2 font-medium ${RUN_STYLE[r.status]}`}>{RUN_LABEL[r.status] ?? r.status}</td>
                      <td className="whitespace-nowrap py-2 text-xs tabular-nums text-muted">
                        {r.num_turns ?? "–"} · {r.duration_ms ? `${Math.round(r.duration_ms / 1000)}s` : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card min-w-0 p-5">
          <h2 className="mb-3 font-semibold">Activity log</h2>
          {events.length === 0 ? <Empty>No agent activity yet.</Empty> : (
            <ul className="space-y-2.5 text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex justify-between gap-3">
                  <div className="min-w-0 break-words">
                    <span className="font-medium">{ACTOR_NAMES[e.actor] ?? e.actor}</span>{" "}
                    <span className={e.type === "tool_denied" || e.type === "task_failed" ? "text-red-700" : "text-slate-600"}>
                      {describeEvent(e as never)}
                    </span>
                    {e.project_title ? <span className="text-xs text-muted"> · {e.project_title}</span> : null}
                  </div>
                  <span className="shrink-0 text-xs text-muted">{timeAgo(e.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
