import Link from "next/link";
import { db } from "@/lib/db";
import { timeAgo } from "@/lib/labels";
import { decideLeadsAction, requestSearchAction } from "../../actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Flash, type FlashParams } from "@/components/Flash";
import { Empty, PageHeader, SectionTitle } from "@/components/ui";

export default async function LeadsPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const [leads, searches, started] = await Promise.all([
    sql`SELECT l.*, s.keyword, s.city AS search_city FROM leads l LEFT JOIN lead_searches s ON s.id = l.search_id
        WHERE l.status = 'new' ORDER BY l.review_count DESC NULLS LAST, l.created_at DESC LIMIT 300`,
    sql`SELECT * FROM lead_searches ORDER BY created_at DESC LIMIT 8`,
    sql`SELECT l.name, l.project_id, l.decided_at FROM leads l WHERE l.status = 'started' ORDER BY l.decided_at DESC LIMIT 8`,
  ]);
  const running = searches.some((s) => s.status === "running");

  return (
    <>
      {running ? <AutoRefresh seconds={10} /> : null}
      <PageHeader
        title="Leads"
        subtitle="Businesses the Searcher found on Google Maps without a website. Pick the ones worth a proposal; only those become projects."
      />
      <Flash error={error} ok={ok} />

      <section className="card mb-10 p-5">
        <h2 className="text-xl font-semibold">Find businesses</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          Your request goes to the CEO, who has the Searcher run it. Searches use your internet connection; Google may
          slow you down if you search a lot, so the agency allows at most a few searches per day.
        </p>
        <form action={requestSearchAction} className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="what">What kind of business</label>
            <input className="input" id="what" name="what" required placeholder="e.g. hair salons, restaurants, cleaning companies" />
          </div>
          <div>
            <label className="label" htmlFor="where">Where</label>
            <input className="input" id="where" name="where" required placeholder="e.g. Koblenz" />
          </div>
          <div>
            <label className="label" htmlFor="howMany">How many</label>
            <input className="input" id="howMany" name="howMany" type="number" min={1} max={60} defaultValue={15} />
          </div>
          <button className="btn-primary">Ask the CEO</button>
        </form>
        {searches.length ? (
          <ul className="mt-5 space-y-1 border-t border-line pt-4 text-sm">
            {searches.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2">
                <span>{s.keyword} in {s.city}</span>
                <span className={s.status === "failed" ? "text-danger" : "text-muted"}>
                  {s.status === "running" ? "searching now…" : s.status === "failed" ? `failed: ${String(s.error ?? "").slice(0, 120)}`
                    : `${s.kept ?? 0} new lead(s) from ${s.found ?? 0} places, ${timeAgo(s.created_at)}`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <SectionTitle aside={leads.length ? `${leads.length} waiting for your choice` : undefined}>New leads</SectionTitle>
      {leads.length === 0 ? (
        <Empty>No new leads. Ask for a search above, or post a business yourself in <Link className="font-medium text-brand underline" href="/ceo">Talk to the CEO</Link>.</Empty>
      ) : (
        <form action={decideLeadsAction}>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-muted">
                <tr>
                  <th className="w-10 px-4 py-3"><span className="sr-only">Select</span></th>
                  <th className="px-2 py-3 font-medium">Business</th>
                  <th className="px-2 py-3 font-medium">Place</th>
                  <th className="px-2 py-3 font-medium">Google rating</th>
                  <th className="px-2 py-3 font-medium">Online today</th>
                  <th className="px-4 py-3 font-medium">Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads.map((l) => (
                  <tr key={l.id} className="align-top hover:bg-brand-soft/40">
                    <td className="px-4 py-3">
                      <input type="checkbox" name="leadId" value={l.id} aria-label={`Select ${l.name}`} className="h-4 w-4 accent-[var(--color-brand)]" />
                    </td>
                    <td className="px-2 py-3">
                      <div className="font-semibold">{l.name}</div>
                      <div className="text-muted">{l.category ?? ""}</div>
                    </td>
                    <td className="px-2 py-3">{[l.address, [l.postal_code, l.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "n/a"}</td>
                    <td className="px-2 py-3 tabular-nums">{l.rating ? `${Number(l.rating).toFixed(1).replace(".", ",")} ★ (${l.review_count ?? 0})` : "no rating"}</td>
                    <td className="px-2 py-3">{l.website_kind === "none" ? "No website" : "Only a social page"}</td>
                    <td className="px-4 py-3">
                      {l.maps_url ? <a className="text-brand underline-offset-2 hover:underline" href={l.maps_url} target="_blank" rel="noreferrer noopener">Maps</a> : null}
                      {l.phone ? <div className="text-muted">{l.phone}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button name="decision" value="start" className="btn-primary">Start projects for the ticked leads</button>
            <button name="decision" value="dismiss" className="btn-secondary">Dismiss the ticked leads</button>
          </div>
          <p className="mt-2 text-sm text-muted">Starting a project runs the full package (research, design, PDF, pitch) and uses your Claude usage.</p>
        </form>
      )}

      {started.length ? (
        <section className="mt-10">
          <SectionTitle>Recently started</SectionTitle>
          <ul className="space-y-1 text-sm">
            {started.map((s) => (
              <li key={s.project_id ?? s.name}>
                {s.project_id ? <Link className="text-brand hover:underline" href={`/projects/${s.project_id}`}>{s.name}</Link> : s.name}
                <span className="text-muted"> started {timeAgo(s.decided_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
