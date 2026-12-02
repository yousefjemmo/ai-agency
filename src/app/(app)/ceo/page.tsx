import Link from "next/link";
import { db } from "@/lib/db";
import { postBusinessAction, sendToCeoAction } from "../../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { PageHeader } from "@/components/ui";
import { BusinessFields } from "@/components/BusinessFields";

export default async function CeoChatPage({ searchParams }: { searchParams: FlashParams }) {
  const { error, ok } = await searchParams;
  const sql = db();
  const [messages, [ceo]] = await Promise.all([
    sql`SELECT m.*, p.title AS project_title FROM messages m LEFT JOIN projects p ON p.id = m.project_id
        WHERE (m.sender = 'owner' AND m.recipient = 'ceo') OR (m.sender IN ('ceo', 'system') AND m.recipient = 'owner')
        ORDER BY m.id DESC LIMIT 100`,
    sql`SELECT status FROM agents WHERE id = 'ceo'`,
  ]);
  const ordered = [...messages].reverse();

  return (
    <>
      <PageHeader title="CEO Chat" subtitle="You talk only to the CEO. The CEO manages everyone else." />
      <Flash error={error} ok={ok} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section className="card flex flex-col xl:col-span-3">
          <div className="border-b border-line px-5 py-3 text-sm">
            <span className="font-medium">CEO</span>{" "}
            <span className="text-muted">
              · {ceo.status === "offline" ? "offline: starts reading and answering in Phase 2" : ceo.status}
            </span>
          </div>
          <div className="flex max-h-[60vh] min-h-64 flex-col gap-3 overflow-y-auto p-5">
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
                      className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                        m.kind === "system"
                          ? "bg-slate-100 text-slate-600"
                          : mine
                            ? "bg-brand text-white"
                            : "border border-line bg-white"
                      }`}
                    >
                      {m.body}
                    </div>
                    <div className={`mt-1 text-xs text-muted ${mine ? "text-right" : ""}`}>
                      {m.kind === "system" ? "Decision log · " : ""}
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
              placeholder="Write to the CEO… (saved now, answered once the CEO is online in Phase 2)" />
            <button className="btn-primary self-end">Send</button>
          </form>
        </section>

        <section className="card p-5 xl:col-span-2">
          <h2 className="font-semibold">Post a new business</h2>
          <p className="mb-4 mt-1 text-sm text-muted">
            Fill in what you know. Only the name is required. The CEO receives it and starts a project.
            Duplicates are detected automatically.
          </p>
          <form action={postBusinessAction} className="space-y-4">
            <BusinessFields />
            <button className="btn-primary w-full">Hand to the CEO</button>
          </form>
        </section>
      </div>
    </>
  );
}
