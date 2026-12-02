import Link from "next/link";
import { db } from "@/lib/db";
import { dashboardStats } from "@/lib/stats";
import { ACTOR_NAMES, AGENT_STATUS_LABELS, EVENT_LABELS, timeAgo } from "@/lib/labels";
import { formatEur } from "@/lib/pricing";
import { getPricing } from "@/lib/settings";
import { Empty, PageHeader } from "@/components/ui";

function Stat({ label, value, hint, href }: { label: string; value: string | number; hint?: string; href?: string }) {
  const body = (
    <div className="card h-full p-4 transition hover:border-slate-300">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const AGENT_DOT: Record<string, string> = {
  offline: "bg-slate-300",
  idle: "bg-sky-400",
  working: "bg-emerald-500",
  waiting_capacity: "bg-amber-400",
  in_meeting: "bg-violet-500",
  error: "bg-red-500",
};

export default async function DashboardPage() {
  const sql = db();
  const [s, agents, events, pricing] = await Promise.all([
    dashboardStats(sql),
    sql`SELECT a.*, t.kind AS task_kind FROM agents a LEFT JOIN tasks t ON t.id = a.current_task_id ORDER BY sort_order`,
    sql`SELECT e.*, p.title AS project_title FROM events e LEFT JOIN projects p ON p.id = e.project_id
        ORDER BY e.id DESC LIMIT 12`,
    getPricing(sql),
  ]);
  const potential = s.open_approved * pricing.basePrice;

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live numbers from the company database." />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Businesses posted" value={s.businesses} href="/board" />
        <Stat label="Confirmed no website" value={s.confirmed_no_website} hint="Checked by the Researcher" />
        <Stat label="Researched" value={s.researched} />
        <Stat label="Design briefs" value={s.briefs} />
        <Stat label="PDF previews" value={s.pdfs} />
        <Stat label="Pitch texts" value={s.pitch_texts} />
        <Stat label="Under editor review" value={s.under_review} />
        <Stat label="Awaiting your approval" value={s.awaiting_owner} href="/approvals" />
        <Stat label="Approved projects" value={s.approved} />
        <Stat label="Active projects" value={s.active} />
        <Stat label="Deals won" value={s.deals_won} hint={s.won_revenue ? formatEur(s.won_revenue) : undefined} />
        <Stat
          label="Potential revenue"
          value={formatEur(potential)}
          hint={`${s.open_approved} approved × ${formatEur(pricing.basePrice)} base`}
        />
      </section>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-5">
        <section className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Team</h2>
            <span className="text-xs text-muted">{s.pending_tasks} pending assignments</span>
          </div>
          <ul className="divide-y divide-line">
            {agents.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{a.name}</div>
                  <div className="truncate text-xs text-muted">{a.role}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  <span className={`h-2 w-2 rounded-full ${AGENT_DOT[a.status] ?? "bg-slate-300"}`} />
                  {AGENT_STATUS_LABELS[a.status] ?? a.status}
                </div>
              </li>
            ))}
          </ul>
          {agents.every((a) => a.status === "offline") ? (
            <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-muted">
              The agents are not running yet. They come online in Phase 2. Until then nothing is shown as
              &ldquo;working&rdquo;, because nothing is.
            </p>
          ) : null}
        </section>

        <section className="card p-5 lg:col-span-3">
          <h2 className="mb-4 font-semibold">Recent activity</h2>
          {events.length === 0 ? (
            <Empty>
              No activity yet. Post your first business in the <Link className="text-brand underline" href="/ceo">CEO Chat</Link>.
            </Empty>
          ) : (
            <ul className="space-y-3">
              {events.map((e) => (
                <li key={e.id} className="flex items-start justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium">{ACTOR_NAMES[e.actor] ?? e.actor}</span>{" "}
                    <span className="text-slate-600">{EVENT_LABELS[e.type] ?? e.type.replaceAll("_", " ")}</span>
                    {e.project_title ? (
                      <>
                        {" · "}
                        <Link className="text-brand hover:underline" href={`/projects/${e.project_id}`}>
                          {e.project_title}
                        </Link>
                      </>
                    ) : null}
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
