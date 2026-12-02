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
      <PageHeader title="Project Board" subtitle="Each card is one business. Columns are the real project status." />
      <Flash error={error} ok={ok} />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
        <div className="flex gap-4" style={{ minWidth: `${PROJECT_STATUSES.length * 236}px` }}>
          {PROJECT_STATUSES.map((s) => {
            const items = byStatus.get(s)!;
            return (
              <section key={s} className="w-56 shrink-0">
                <div className="mb-2 flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{STATUS_LABELS[s]}</h2>
                  <span className="rounded-full bg-slate-200 px-2 text-xs font-medium text-slate-600">{items.length}</span>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-100/70 p-2" style={{ minHeight: 120 }}>
                  {items.map((p) => (
                    <Link key={p.id} href={`/projects/${p.id}`} className="card block p-3 hover:border-slate-300">
                      <div className="text-sm font-medium leading-snug">{p.title}</div>
                      <div className="mt-1 text-xs text-muted">{p.category ?? "No category"}</div>
                      <div className="mt-2 flex items-center justify-between text-xs text-muted">
                        <span>{timeAgo(p.updated_at)}</span>
                        {p.pending ? <span className="font-medium text-amber-700">{p.pending} to approve</span> : null}
                        {p.deal_status === "won" ? <span className="font-medium text-emerald-700">Won</span> : null}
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
