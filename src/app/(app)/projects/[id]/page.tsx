import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { actionGateBlocker, gateStates, GATE_LABELS, type ActionGate, type Gate } from "@/lib/approvals";
import { ACTOR_NAMES, DELIVERABLE_LABELS, describeEvent, timeAgo, type ProjectStatus } from "@/lib/labels";
import { AutoRefresh } from "@/components/AutoRefresh";
import { formatEur } from "@/lib/pricing";
import {
  authorizeGateAction, deletePhotoAction, eraseBusinessAction, rejectBusinessAction, retryTaskAction, updateBusinessAction,
  updateDealAction, uploadPhotosAction,
} from "../../../actions";
import { DeliverableView, fileUrl } from "@/components/DeliverableView";
import { ApprovalCard, type PendingRequest } from "@/components/ApprovalCard";
import { BusinessFields } from "@/components/BusinessFields";
import { Flash } from "@/components/Flash";
import { Empty, PageHeader, StatusPill } from "@/components/ui";

const WEBSITE_STATUS: Record<string, string> = {
  unverified: "Not checked yet",
  none: "Confirmed: no website",
  has_website: "Has a website",
  broken: "Website listed but not working",
};

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sql = db();
  const [project] = await sql`
    SELECT p.*, b.id AS business_id, b.name, b.category, b.city, b.postal_code, b.address, b.maps_url, b.phone,
           b.email, b.opening_hours, b.rating, b.review_count, b.website_status, b.website_url, b.owner_notes, b.listed_website,
           b.research_notes
    FROM projects p JOIN businesses b ON b.id = p.business_id WHERE p.id = ${id}`;
  if (!project) notFound();

  const [deliverables, pending, decisions, tasks, states, timeline, photos] = await Promise.all([
    sql`SELECT * FROM deliverables WHERE project_id = ${id} ORDER BY kind, version DESC`,
    sql`SELECT r.id, r.project_id, ${project.title}::text AS project_title, r.gate, r.summary, r.created_at,
               d.version, d.content, d.file_path, d.meta
        FROM approval_requests r LEFT JOIN deliverables d ON d.id = r.deliverable_id
        WHERE r.project_id = ${id} AND r.status = 'pending' ORDER BY r.created_at`,
    sql`SELECT * FROM approval_decisions WHERE project_id = ${id} ORDER BY id DESC`,
    sql`SELECT t.*, a.name AS agent_name FROM tasks t JOIN agents a ON a.id = t.agent_id
        WHERE t.project_id = ${id} AND t.kind <> 'inbox' ORDER BY t.created_at DESC`,
    gateStates(sql, id),
    sql`SELECT * FROM events WHERE project_id = ${id} ORDER BY id DESC LIMIT 60`,
    sql`SELECT id, file_path, original_name, width, height FROM photos WHERE project_id = ${id} ORDER BY uploaded_at`,
  ]);
  const KIND_ORDER = ["design_pdf", "pitch_text", "pricing_note", "editor_review", "design_brief", "research_report"];
  const latest = new Map<string, (typeof deliverables)[number]>();
  for (const d of deliverables) if (!latest.has(d.kind)) latest.set(d.kind, d);
  const rejected = project.status === "rejected";
  const back = `/projects/${id}`;

  return (
    <>
      <AutoRefresh seconds={8} />
      <div className="mb-2 text-sm"><Link href="/board" className="text-muted hover:text-brand hover:underline">Back to all projects</Link></div>
      <PageHeader title={project.name} subtitle={[project.category, project.city].filter(Boolean).join(" · ")}>
        <StatusPill status={project.status as ProjectStatus} />
      </PageHeader>
      <Flash error={error} ok={ok} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {pending.length > 0 ? (
            <section className="space-y-4">
              <h2 className="text-xl font-semibold">Waiting for your decision</h2>
              {pending.map((r) => (
                <ApprovalCard key={r.id} r={r as unknown as PendingRequest} back={back} showProject={false} />
              ))}
            </section>
          ) : null}

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Deliverables</h2>
            {latest.size === 0 ? (
              <Empty>No deliverables yet. They appear here as soon as the team submits them.</Empty>
            ) : (
              <div className="space-y-4">
                {[...latest.values()].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)).map((d) => (
                  <div key={d.id} className="rounded-xl border border-line p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-medium">
                        {DELIVERABLE_LABELS[d.kind] ?? d.kind}
                        {d.kind === "pricing_note" ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">only for you</span> : null}
                      </span>
                      <span className="text-xs text-muted">
                        v{d.version} · by {ACTOR_NAMES[d.created_by] ?? d.created_by} · {timeAgo(d.created_at)}
                      </span>
                    </div>
                    <DeliverableView d={d as never} />
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Next steps (your authorization)</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {(["build_website", "publish_website"] as ActionGate[]).map((g) => {
                const blocker = actionGateBlocker(g, states);
                const done = states[g].decision === "approved";
                return (
                  <form key={g} action={authorizeGateAction} className="rounded-xl border border-line p-4">
                    <input type="hidden" name="projectId" value={id} />
                    <input type="hidden" name="gate" value={g} />
                    <div className="text-sm font-medium">{GATE_LABELS[g]}</div>
                    <p className="mt-1 text-xs text-muted">
                      {done
                        ? `Authorized ${timeAgo(states[g].decidedAt!)}.`
                        : blocker ?? "Ready. Nothing happens until you authorize it."}
                    </p>
                    {!done && !blocker ? (
                      <>
                        <label className="mt-3 flex items-start gap-2 text-xs">
                          <input type="checkbox" name="confirm" value="yes" className="mt-0.5" />
                          I authorize this step for {project.name}.
                        </label>
                        <input name="comment" className="input mt-2" placeholder="Optional note" />
                        <button className="btn-primary mt-3 w-full">Authorize</button>
                      </>
                    ) : null}
                  </form>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-muted">
              Building and publishing real websites is a later phase. Authorizing here only records your permission.
            </p>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Approval history</h2>
            {decisions.length === 0 ? (
              <Empty>No decisions yet.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {decisions.map((d) => (
                  <li key={d.id} className="flex flex-wrap justify-between gap-2 border-b border-line pb-2 last:border-0">
                    <span>
                      <span className="font-medium">{GATE_LABELS[d.gate as Gate]}</span>
                      {d.deliverable_version ? <span className="text-muted"> v{d.deliverable_version}</span> : null}
                      {": "}
                      {d.decision.replace("_", " ")}
                      {d.comment ? <span className="text-slate-600"> ({d.comment})</span> : null}
                    </span>
                    <span className="text-xs text-muted">
                      {new Date(d.decided_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Assignments</h2>
            {tasks.length === 0 ? (
              <Empty>No assignments yet. The Team Leader creates them after the CEO hands over the project.</Empty>
            ) : (
              <ul className="space-y-3 text-sm">
                {tasks.map((t) => (
                  <li key={t.id} className="rounded-xl border border-line p-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{t.agent_name}: {t.kind}{t.parent_task_id ? " (revision)" : ""}</span>
                      <span className={`text-xs font-medium ${t.status === "failed" ? "text-red-700" : "text-muted"}`}>
                        {t.status.replace("_", " ")}{t.attempts > 1 ? ` · attempt ${t.attempts}` : ""}
                      </span>
                    </div>
                    {t.result_summary ? <div className="mt-1 text-xs text-slate-600">{t.result_summary}</div> : null}
                    {t.error && t.status !== "completed" ? <div className="mt-1 text-xs text-red-700">{String(t.error).slice(0, 300)}</div> : null}
                    {t.status === "failed" ? (
                      <form action={retryTaskAction} className="mt-2">
                        <input type="hidden" name="taskId" value={t.id} />
                        <input type="hidden" name="back" value={back} />
                        <button className="btn-secondary text-xs">Try again</button>
                      </form>
                    ) : null}
                    {t.instructions ? (
                      <details className="mt-1 text-xs text-muted">
                        <summary className="cursor-pointer">Instructions from the Team Leader</summary>
                        <p className="mt-1 whitespace-pre-wrap">{t.instructions}</p>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Timeline</h2>
            {timeline.length === 0 ? <Empty>No activity yet.</Empty> : (
              <ul className="space-y-2 text-sm">
                {timeline.map((e) => (
                  <li key={e.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{ACTOR_NAMES[e.actor] ?? e.actor}</span>{" "}
                      <span className="text-slate-600">{describeEvent(e as never)}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted">{timeAgo(e.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card p-5 text-sm">
            <h2 className="mb-3 font-semibold">Business</h2>
            <dl className="space-y-2">
              <Row k="Website" v={`${WEBSITE_STATUS[project.website_status]}${project.listed_website ? ` (on Google: ${project.listed_website})` : ""}`} />
              <Row k="Address" v={[project.address, [project.postal_code, project.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")} />
              <Row k="Phone" v={project.phone} />
              <Row k="Email" v={project.email} />
              <Row k="Rating" v={project.rating ? `${project.rating} ★ (${project.review_count ?? 0} reviews)` : null} />
              <Row k="Opening hours" v={project.opening_hours} />
              {project.maps_url ? (
                <div>
                  <dt className="text-xs text-muted">Google Maps</dt>
                  <dd><a className="text-brand hover:underline" href={project.maps_url} target="_blank" rel="noreferrer noopener">Open listing ↗</a></dd>
                </div>
              ) : null}
              <Row k="Your notes" v={project.owner_notes} />
            </dl>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-brand">Edit details</summary>
              <form action={updateBusinessAction} className="mt-3 space-y-3">
                <input type="hidden" name="businessId" value={project.business_id} />
                <input type="hidden" name="projectId" value={id} />
                <BusinessFields
                  v={{
                    name: project.name, category: project.category, city: project.city, postalCode: project.postal_code,
                    address: project.address, mapsUrl: project.maps_url, phone: project.phone, email: project.email,
                    openingHours: project.opening_hours, rating: project.rating, reviewCount: project.review_count,
                    ownerNotes: project.owner_notes, listedWebsite: project.listed_website,
                  }}
                />
                <button className="btn-primary w-full">Save details</button>
              </form>
            </details>
          </section>

          <section className="card p-5 text-sm">
            <h2 className="mb-1 font-semibold">Photos ({photos.length})</h2>
            <p className="mb-3 text-xs text-muted">Used by the Planner and Web Designer. Visible only to you and the agents.</p>
            {photos.length ? (
              <div className="mb-3 grid grid-cols-3 gap-2">
                {photos.map((ph) => (
                  <form key={ph.id} action={deletePhotoAction} className="group relative">
                    <input type="hidden" name="projectId" value={id} />
                    <input type="hidden" name="photoId" value={ph.id} />
                    <a href={fileUrl(ph.file_path)} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(ph.file_path)} alt={ph.original_name ?? "Photo"} className="aspect-square w-full rounded-lg object-cover" />
                    </a>
                    <button title="Remove photo" aria-label={`Remove ${ph.original_name ?? "photo"}`}
                      className="absolute right-1 top-1 rounded-full bg-white/90 px-1.5 text-xs text-red-700 shadow">✕</button>
                  </form>
                ))}
              </div>
            ) : null}
            <form action={uploadPhotosAction} className="space-y-2">
              <input type="hidden" name="projectId" value={id} />
              <input name="photos" type="file" multiple required accept="image/jpeg,image/png,image/webp" aria-label="Choose photos"
                className="block w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand" />
              <button className="btn-secondary w-full">Upload photos</button>
            </form>
          </section>

          <section className="card p-5 text-sm">
            <h2 className="mb-3 font-semibold">Deal</h2>
            <form action={updateDealAction} className="space-y-3">
              <input type="hidden" name="projectId" value={id} />
              <div>
                <label className="label" htmlFor="dealStatus">Status</label>
                <select id="dealStatus" name="dealStatus" defaultValue={project.deal_status} className="input">
                  <option value="open">Open</option>
                  <option value="won">Won: customer wants the website</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="agreedPrice">Agreed price (€)</label>
                <input id="agreedPrice" name="agreedPrice" inputMode="decimal" className="input"
                  defaultValue={project.agreed_price ?? ""} placeholder="e.g. 350" />
              </div>
              {project.agreed_price ? <p className="text-xs text-muted">Recorded: {formatEur(Number(project.agreed_price))}</p> : null}
              <button className="btn-secondary w-full">Save deal</button>
            </form>
          </section>

          {!rejected ? (
            <section className="card p-5 text-sm">
              <h2 className="mb-1 font-semibold">Reject this business</h2>
              <p className="mb-3 text-xs text-muted">Stops all work and withdraws open approvals. The history is kept.</p>
              <form action={rejectBusinessAction} className="space-y-2">
                <input type="hidden" name="projectId" value={id} />
                <input name="comment" className="input" placeholder="Reason (optional)" />
                <button className="btn-danger w-full">Reject business</button>
              </form>
            </section>
          ) : null}
          <section className="card border-red-100 p-5 text-sm">
            <h2 className="mb-1 font-semibold text-red-800">Delete all data</h2>
            <p className="mb-3 text-xs text-muted">
              Permanently erases this business: details, photos, PDFs, texts, messages and logs about it (e.g. if the
              business asks you to delete its data). This cannot be undone.
            </p>
            <form action={eraseBusinessAction} className="space-y-2">
              <input type="hidden" name="projectId" value={id} />
              <label className="label" htmlFor="confirmName">Type the business name to confirm: <b>{project.name}</b></label>
              <input id="confirmName" name="confirmName" className="input" autoComplete="off" required />
              <button className="btn-danger w-full">Delete everything</button>
            </form>
          </section>
        </aside>
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="whitespace-pre-wrap">{v || <span className="text-slate-400">n/a</span>}</dd>
    </div>
  );
}
