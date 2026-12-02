import { db } from "@/lib/db";
import { AGENT_STATUS_LABELS } from "@/lib/labels";
import { PageHeader } from "@/components/ui";

export default async function OfficePage() {
  const agents = await db()`SELECT id, name, status FROM agents ORDER BY sort_order`;
  return (
    <>
      <PageHeader title="Virtual Office" subtitle="The isometric office is built in Phase 4, once the agents are doing real work." />
      <section className="card p-6">
        <p className="max-w-2xl text-sm text-slate-600">
          Every character&apos;s animation will come only from real agent events stored in the database
          (task started, web page read, message sent, meeting, task finished). The office is not drawn yet,
          because there is no agent activity to show yet. Current state of each employee:
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {agents.map((a) => (
            <li key={a.id} className="rounded-xl border border-line p-4">
              <div className="text-sm font-medium">{a.name}</div>
              <div className="text-xs text-muted">{AGENT_STATUS_LABELS[a.status] ?? a.status}</div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
