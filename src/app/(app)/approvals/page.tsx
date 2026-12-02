import Link from "next/link";
import { db } from "@/lib/db";
import { GATE_LABELS, type Gate } from "@/lib/approvals";
import { ApprovalCard, type PendingRequest } from "@/components/ApprovalCard";
import { Flash, type FlashParams } from "@/components/Flash";
import { Empty, PageHeader } from "@/components/ui";

const DECISION_STYLE: Record<string, string> = {
  approved: "text-emerald-700",
  rejected: "text-red-700",
  changes_requested: "text-amber-700",
};
const DECISION_LABEL: Record<string, string> = {
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
};

export default async function ApprovalsPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const [pending, history] = await Promise.all([
    sql`SELECT r.id, r.project_id, p.title AS project_title, r.gate, r.summary, r.created_at,
               d.version, d.content, d.file_path, d.meta
        FROM approval_requests r
        JOIN projects p ON p.id = r.project_id
        LEFT JOIN deliverables d ON d.id = r.deliverable_id
        WHERE r.status = 'pending' ORDER BY r.created_at`,
    sql`SELECT a.*, p.title AS project_title FROM approval_decisions a JOIN projects p ON p.id = a.project_id
        ORDER BY a.id DESC LIMIT 50`,
  ]);

  return (
    <>
      <PageHeader title="Approvals" subtitle="Nothing moves past these gates without your decision. Every decision is logged permanently." />
      <Flash error={error} ok={ok} />

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Waiting for you ({pending.length})</h2>
      {pending.length === 0 ? (
        <Empty>Nothing to approve right now. The CEO will present finished work here.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {pending.map((r) => (
            <ApprovalCard key={r.id} r={r as unknown as PendingRequest} back="/approvals" />
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-10 text-sm font-semibold uppercase tracking-wide text-muted">Decision history</h2>
      {history.length === 0 ? (
        <Empty>No decisions yet.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">When</th>
                <th className="px-4 py-2.5 font-medium">Business</th>
                <th className="px-4 py-2.5 font-medium">Gate</th>
                <th className="px-4 py-2.5 font-medium">Decision</th>
                <th className="px-4 py-2.5 font-medium">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted">
                    {new Date(h.decided_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-2.5">
                    <Link className="text-brand hover:underline" href={`/projects/${h.project_id}`}>{h.project_title}</Link>
                  </td>
                  <td className="px-4 py-2.5">
                    {GATE_LABELS[h.gate as Gate]}
                    {h.deliverable_version ? <span className="text-muted"> v{h.deliverable_version}</span> : null}
                  </td>
                  <td className={`px-4 py-2.5 font-medium ${DECISION_STYLE[h.decision]}`}>{DECISION_LABEL[h.decision]}</td>
                  <td className="px-4 py-2.5 text-slate-600">{h.comment ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
