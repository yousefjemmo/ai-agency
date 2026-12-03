import Link from "next/link";
import { db } from "@/lib/db";
import { postBusinessAction, sendToCeoAction } from "../../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { PageHeader } from "@/components/ui";
import { BusinessFields } from "@/components/BusinessFields";
import { AutoRefresh } from "@/components/AutoRefresh";
import { RichText } from "@/components/RichText";
import { agentsWithStatus } from "@/lib/engine-status";
import { AGENT_STATUS_LABELS } from "@/lib/labels";

export default async function CeoChatPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const [messages, { agents }] = await Promise.all([
    sql`SELECT m.*, p.title AS project_title FROM messages m LEFT JOIN projects p ON p.id = m.project_id
        WHERE (m.sender = 'owner' AND m.recipient = 'ceo') OR (m.sender IN ('ceo', 'system') AND m.recipient = 'owner')
        ORDER BY m.id DESC LIMIT 100`,
    agentsWithStatus(sql),
  ]);
  const ceo = agents.find((a) => a.id === "ceo")!;
  // Newest first + flex-col-reverse keeps the chat scrolled to the latest message.
  const ordered = messages;

  return (
    <>
      <AutoRefresh />
      <PageHeader title="Talk to the CEO" subtitle="Post a business or ask a question. The CEO hands the work to the team and reports back here." />
      <Flash error={error} ok={ok} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section className="card flex flex-col xl:col-span-3">
          <div className="border-b border-line px-5 py-3 text-sm">
            <span className="font-medium">CEO</span>{" "}
            <span className="text-muted">
              · {ceo.shown_status === "working" ? "is reading and answering…"
                : ceo.shown_status === "offline" ? "offline: the agent engine is not running. Your messages are saved."
                : AGENT_STATUS_LABELS[ceo.shown_status]}
            </span>
          </div>
          <div className="flex max-h-[70vh] min-h-64 flex-1 flex-col-reverse gap-3 overflow-y-auto p-5">
            {ordered.length === 0 ? (
              <p className="m-auto text-center text-sm text-muted">
                No messages yet. Post a business with the form, or write to the CEO below.
              </p>
            ) : (
              ordered.map((m) => {
                const mine = m.sender === "owner";
                return (
                  <div key={m.id} className={`max-w-[85%] ${mine ? "self-end" : "self-start"}`}>
                    <div
                      className={`${mine ? "whitespace-pre-wrap" : ""} rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${
                        m.kind === "system"
                          ? "bg-brand-soft/60 text-muted"
                          : mine
                            ? "bg-brand text-white"
                            : "border border-line bg-white"
                      }`}
                    >
                      {mine ? m.body : <RichText text={m.body} />}
                    </div>
                    <div className={`mt-1 text-xs text-muted ${mine ? "text-right" : ""}`}>
                      {m.sender === "system" ? "System · " : m.kind === "system" ? "Decision log · " : m.sender === "ceo" ? "CEO · " : ""}
                      {new Date(m.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                      {m.project_title ? (
                        <>
                          {" · "}
                          <Link className="hover:underline" href={`/projects/${m.project_id}`}>{m.project_title}</Link>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <form action={sendToCeoAction} className="flex gap-2 border-t border-line p-3">
            <label htmlFor="body" className="sr-only">Message to the CEO</label>
            <textarea id="body" name="body" rows={2} required maxLength={5000} className="input flex-1 resize-none"
              placeholder="Write to the CEO…" />
            <button className="btn-primary self-end">Send</button>
          </form>
        </section>

        <section className="card p-5 xl:col-span-2">
          <h2 className="text-xl font-semibold">Post a business</h2>
          <p className="mb-4 mt-1 text-sm text-muted">
            Fill in what you know. Only the name is required. The CEO receives it and starts a project.
            Duplicates are detected automatically.
          </p>
          <form action={postBusinessAction} className="space-y-4">
            <BusinessFields />
            <div>
              <label className="label" htmlFor="photos">Photos (optional, JPG/PNG/WebP, up to 15)</label>
              <input id="photos" name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp"
                className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand" />
              <p className="mt-1 text-xs text-muted">The Planner and Web Designer use them in the design. You can add more later on the project page.</p>
            </div>
            <button className="btn-primary w-full py-3 text-base">Hand it to the CEO</button>
          </form>
        </section>
      </div>
    </>
  );
}
