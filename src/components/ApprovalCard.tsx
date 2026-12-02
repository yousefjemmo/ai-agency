import Link from "next/link";
import { decideAction } from "@/app/actions";
import { GATE_LABELS, type Gate } from "@/lib/approvals";
import { timeAgo } from "@/lib/labels";

export type PendingRequest = {
  id: string;
  project_id: string;
  project_title: string;
  gate: Gate;
  summary: string | null;
  created_at: Date;
  version: number | null;
  content: string | null;
  file_path: string | null;
};

export function ApprovalCard({ r, back, showProject = true }: { r: PendingRequest; back: string; showProject?: boolean }) {
  return (
    <article className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-amber-50/60 px-5 py-3">
        <div>
          <div className="text-sm font-semibold">
            {GATE_LABELS[r.gate]}
            {r.version ? <span className="font-normal text-muted"> · version {r.version}</span> : null}
          </div>
          {showProject ? (
            <Link href={`/projects/${r.project_id}`} className="text-xs text-brand hover:underline">{r.project_title}</Link>
          ) : null}
        </div>
        <span className="text-xs text-muted">Presented by the CEO {timeAgo(r.created_at)}</span>
      </header>
      <div className="space-y-3 px-5 py-4">
        {r.summary ? <p className="text-sm text-slate-700">{r.summary}</p> : null}
        {r.content ? (
          <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-relaxed">
            {r.content}
          </div>
        ) : null}
        {r.file_path ? (
          <p className="text-sm text-muted">PDF file: {r.file_path} (opening PDFs in the browser arrives with the PDF pipeline in Phase 3)</p>
        ) : null}
      </div>
      <form action={decideAction} className="space-y-3 border-t border-line px-5 py-4">
        <input type="hidden" name="requestId" value={r.id} />
        <input type="hidden" name="back" value={back} />
        <div>
          <label className="label" htmlFor={`c-${r.id}`}>Comment (required when you request changes)</label>
          <textarea id={`c-${r.id}`} name="comment" rows={2} className="input" placeholder="e.g. Use warmer colours, mention parking" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button name="decision" value="approved" className="btn-success">Approve</button>
          <button name="decision" value="changes_requested" className="btn-secondary">Request changes</button>
          <button name="decision" value="rejected" className="btn-danger">Reject business</button>
        </div>
      </form>
    </article>
  );
}
