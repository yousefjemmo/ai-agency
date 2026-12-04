import Link from "next/link";
import { db } from "@/lib/db";
import { dashboardStats } from "@/lib/stats";
import { ACTOR_NAMES, describeEvent, timeAgo } from "@/lib/labels";
import { agentsWithStatus } from "@/lib/engine-status";
import { formatEur } from "@/lib/pricing";
import { getPricing } from "@/lib/settings";
import { AgentStatus } from "@/components/AgentStatus";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Empty, PageHeader, SectionTitle } from "@/components/ui";

export default async function DashboardPage() {
  const sql = db();
  const [s, { engine, agents }, events, pricing] = await Promise.all([
    dashboardStats(sql),
    agentsWithStatus(sql),
    // Only the steps that matter to the owner; every technical detail stays in Team & logs.
    sql`SELECT e.*, p.title AS project_title FROM events e LEFT JOIN projects p ON p.id = e.project_id
        WHERE e.type IN ('business_posted', 'delegated', 'task_assigned', 'deliverable_submitted', 'revision_requested',
          'reported_to_ceo', 'approval_requested', 'approval_decided', 'opportunity_rejected', 'gate_authorized',
          'task_failed', 'waiting_for_capacity', 'deal_updated', 'photos_uploaded', 'business_erased', 'task_retried',
          'leads_found', 'lead_started', 'lead_dismissed')
        ORDER BY e.id DESC LIMIT 14`,
    getPricing(sql),
  ]);
  const potential = s.open_approved * pricing.basePrice;

  // The production line, in the order work actually flows.
  const stations: { label: string; value: number; href?: string; owner?: boolean }[] = [
    { label: "Leads to pick", value: s.new_leads, href: "/leads", owner: true },
    { label: "Projects started", value: s.businesses, href: "/board" },
    { label: "Researched", value: s.researched },
    { label: "Design planned", value: s.briefs },
    { label: "PDF designed", value: s.pdfs },
    { label: "Pitch written", value: s.pitch_texts },
    { label: "Waiting for you", value: s.awaiting_owner, href: "/approvals", owner: true },
    { label: "Approved", value: s.approved },
    { label: "Customers won", value: s.deals_won },
  ];

  return (
    <>
      <AutoRefresh />
      <PageHeader
        title="Overview"
        subtitle={s.awaiting_owner
          ? `${s.awaiting_owner} decision${s.awaiting_owner > 1 ? "s are" : " is"} waiting for you. Everything else is moving on its own.`
          : "Nothing is waiting for you right now. Post a business to keep the team busy."}
      />

      <section aria-label="Production line" className="card overflow-hidden">
        <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
          {stations.map((st, i) => {
            const body = (
              <>
                <span className={`font-display text-4xl font-semibold leading-none tabular-nums md:text-5xl ${st.owner && st.value ? "text-brand-deep" : st.value ? "text-ink" : "text-muted/50"}`}>
                  {st.value}
                </span>
                <span className={`mt-3 block text-sm leading-snug ${st.owner && st.value ? "font-semibold text-brand-deep" : "text-muted"}`}>{st.label}</span>
              </>
            );
            const cls = `relative block h-full px-5 py-6 ${i > 0 ? "border-l border-line" : ""} ${
              st.owner && st.value ? "bg-saffron" : st.owner ? "bg-saffron-soft" : ""}`;
            return (
              <li key={st.label} className="border-b border-line 2xl:border-b-0">
                {st.href ? <Link href={st.href} className={`${cls} hover:bg-brand-soft/60 ${st.owner && st.value ? "hover:bg-saffron/90" : ""}`}>{body}</Link> : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ol>
        <p className="border-t border-line px-5 py-3 text-sm text-muted">
          {s.deals_won ? <>Won so far: <b className="text-ink">{formatEur(s.won_revenue)}</b>. </> : null}
          {s.open_approved
            ? <>Approved but not yet sold: {s.open_approved}, worth at least <b className="text-ink">{formatEur(potential)}</b> at your base price.</>
            : <>When you approve a package, its value at your base price ({formatEur(pricing.basePrice)}) shows up here.</>}
        </p>
      </section>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-5">
        <section className="lg:col-span-2">
          <SectionTitle aside={s.pending_tasks ? `${s.pending_tasks} tasks queued` : undefined}>
            <Link href="/team" className="hover:text-brand">Your team</Link>
          </SectionTitle>
          <ul className="card divide-y divide-line">
            {agents.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-medium">{a.name}</div>
                  <div className="truncate text-sm text-muted">
                    {a.shown_status === "working" && a.task_project_title
                      ? `${a.task_kind === "inbox" ? "Reading messages" : `Working on the ${a.task_kind}`} for ${a.task_project_title}`
                      : a.role}
                  </div>
                </div>
                <div className="shrink-0"><AgentStatus status={a.shown_status} /></div>
              </li>
            ))}
          </ul>
          {!engine.online ? (
            <p className="mt-3 rounded-md bg-saffron-soft px-4 py-3 text-sm text-saffron-ink">
              The agents are switched off, so nobody is working. Start Docker Desktop and the agency
              (double-click <b>Start Agency</b>).{engine.heartbeatAt ? ` Last seen ${timeAgo(engine.heartbeatAt)}.` : ""}
            </p>
          ) : null}
        </section>

        <section className="lg:col-span-3">
          <SectionTitle>What happened</SectionTitle>
          {events.length === 0 ? (
            <Empty>Nothing yet. <Link className="font-medium text-brand underline" href="/ceo">Post your first business</Link> and the team starts.</Empty>
          ) : (
            <ol className="relative space-y-4 border-l-2 border-brand-soft pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative text-[15px] leading-snug">
                  <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-canvas bg-brand" />
                  <span className="font-semibold">{ACTOR_NAMES[e.actor] ?? e.actor}</span>{" "}
                  <span className="text-ink/80">{describeEvent(e as never)}</span>
                  {e.project_title ? (
                    <> for <Link className="text-brand underline-offset-2 hover:underline" href={`/projects/${e.project_id}`}>{e.project_title}</Link></>
                  ) : null}
                  <span className="mt-0.5 block text-xs text-muted">{timeAgo(e.created_at)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
