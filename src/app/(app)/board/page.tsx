import Link from "next/link";
import { db } from "@/lib/db";
import { PROJECT_STATUSES, STATUS_LABELS, timeAgo, type ProjectStatus } from "@/lib/labels";
import { PageHeader } from "@/components/ui";
import { Flash, type FlashParams } from "@/components/Flash";

export default async function BoardPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const projects = await sql`
    SELECT p.id, p.title, p.status, p.updated_at, p.deal_status, b.category,
      (SELECT count(*) FROM approval_requests r WHERE r.project_id = p.id AND r.status = 'pending')::int AS pending
    FROM projects p JOIN businesses b ON b.id = p.business_id
    ORDER BY p.updated_at DESC`;
  const byStatus = new Map<ProjectStatus, typeof projects>();
  for (const s of PROJECT_STATUSES) byStatus.set(s, [] as unknown as typeof projects);
  for (const p of projects) byStatus.get(p.status as ProjectStatus)!.push(p);

  return (
    <>
      <PageHeader title="Projects" subtitle="One card per business, sorted by where it is right now." />
      <Flash error={error} ok={ok} />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
        <div className="flex gap-4" style={{ minWidth: `${PROJECT_STATUSES.length * 236}px` }}>
          {PROJECT_STATUSES.map((s) => {
            const items = byStatus.get(s)!;
            return (
              <section key={s} className="w-56 shrink-0">
                <div className="mb-2 flex items-center justify-between px-1">
                  <h2 className={`text-[15px] font-semibold ${s === "awaiting_owner_approval" ? "text-saffron-ink" : "text-ink"}`}>{STATUS_LABELS[s]}</h2>
                  <span className="text-sm tabular-nums text-muted">{items.length}</span>
                </div>
                <div className={`space-y-2 rounded-[10px] p-2 ${s === "awaiting_owner_approval" ? "bg-saffron-soft" : "bg-[#e3e9e4]"}`} style={{ minHeight: 140 }}>
                  {items.map((p) => (
                    <Link key={p.id} href={`/projects/${p.id}`} className="card block p-3 hover:border-slate-300">
                      <div className="text-sm font-medium leading-snug">{p.title}</div>
                      <div className="mt-1 text-xs text-muted">{p.category ?? "No category"}</div>
                      <div className="mt-2 flex items-center justify-between text-xs text-muted">
                        <span>{timeAgo(p.updated_at)}</span>
                        {p.pending ? <span className="rounded bg-saffron px-1.5 font-semibold text-brand-deep">{p.pending} to decide</span> : null}
                        {p.deal_status === "won" ? <span className="font-semibold text-brand">Won</span> : null}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
