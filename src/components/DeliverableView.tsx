export type DeliverableRow = {
  id?: string;
  kind: string;
  version: number | null;
  content: string | null;
  file_path: string | null;
  meta?: Record<string, any> | null;
};

const fileUrl = (rel: string) => `/api/files/${rel.split("/").map(encodeURIComponent).join("/")}`;

/** Shows a deliverable in the most useful form for its kind. */
export function DeliverableView({ d, compact = false }: { d: DeliverableRow; compact?: boolean }) {
  if (d.kind === "design_pdf" && d.file_path) {
    const meta = d.meta ?? {};
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          {meta.desktop ? (
            <a href={fileUrl(d.file_path)} target="_blank" rel="noreferrer"
              className="block overflow-hidden rounded-xl border border-line bg-slate-50" title="Open the PDF">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(meta.desktop)} alt="Desktop preview of the design"
                className={`w-full object-cover object-top ${compact ? "h-56" : "h-80"}`} />
            </a>
          ) : null}
          {meta.mobile ? (
            <div className="hidden overflow-hidden rounded-xl border-4 border-slate-900 sm:block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(meta.mobile)} alt="Mobile preview of the design"
                className={`w-28 object-cover object-top ${compact ? "h-56" : "h-80"}`} />
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={fileUrl(d.file_path)} target="_blank" rel="noreferrer" className="btn-primary">Open PDF</a>
          <a href={`${fileUrl(d.file_path)}?download`} className="btn-secondary">Download</a>
        </div>
        {d.content ? (
          compact ? (
            <details className="text-sm text-slate-600">
              <summary className="cursor-pointer font-medium">Designer notes</summary>
              <p className="mt-1 whitespace-pre-wrap">{d.content}</p>
            </details>
          ) : <p className="whitespace-pre-wrap text-sm text-slate-600"><b>Designer notes:</b> {d.content}</p>
        ) : null}
        {meta.warnings?.length ? <p className="text-xs text-amber-700">Render warnings: {meta.warnings.join("; ")}</p> : null}
      </div>
    );
  }

  if (d.kind === "design_brief" && d.content) {
    let brief: Record<string, any> | null = null;
    try { brief = JSON.parse(d.content); } catch { /* show as text below */ }
    if (brief) {
      return (
        <div className="space-y-3 text-sm">
          <p className="text-slate-700">{brief.style_summary}</p>
          <div className="flex flex-wrap items-center gap-2">
            {Object.entries(brief.colors ?? {}).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs">
                <span className="h-3 w-3 rounded-full border border-line" style={{ background: String(v) }} />{k}
              </span>
            ))}
            <span className="text-xs text-muted">Fonts: {brief.fonts?.heading} / {brief.fonts?.body}</span>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-slate-700">
            {(brief.sections ?? []).map((s: any, i: number) => (
              <li key={i}><b>{s.title}</b> <span className="text-muted">({s.id})</span>: {s.purpose}</li>
            ))}
          </ol>
          {!compact ? (
            <details className="text-xs text-muted">
              <summary className="cursor-pointer">Full brief (all draft texts)</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3">{JSON.stringify(brief, null, 2)}</pre>
            </details>
          ) : null}
        </div>
      );
    }
  }

  const tone =
    d.kind === "pricing_note" ? "border-saffron/40 bg-saffron-soft/60" :
    d.kind === "pitch_text" ? "border-brand-soft bg-white text-[15px] leading-7" : "border-line bg-white";
  return (
    <div className={`overflow-y-auto whitespace-pre-wrap rounded-xl border p-4 text-sm leading-relaxed ${tone} ${compact ? "max-h-72" : "max-h-[28rem]"}`}>
      {d.content}
    </div>
  );
}

export { fileUrl };
