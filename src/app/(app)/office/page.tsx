import { db } from "@/lib/db";
import { agentsWithStatus } from "@/lib/engine-status";
import { AgentStatus } from "@/components/AgentStatus";
import { PageHeader } from "@/components/ui";

export default async function OfficePage() {
  const { agents } = await agentsWithStatus(db());
  return (
    <>
      <PageHeader title="Virtual Office" subtitle="The isometric office is built in Phase 4. The live status below is already real." />
      <section className="card p-6">
        <p className="max-w-2xl text-sm text-slate-600">
          Every character&apos;s animation will come only from real agent events stored in the database
          (task started, web page read, message sent, meeting, task finished). Those events are already being
          recorded now; see Team &amp; Logs. Current state of each employee:
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {agents.map((a) => (
            <li key={a.id} className="rounded-xl border border-line p-4">
              <div className="text-sm font-medium">{a.name}</div>
              <AgentStatus status={a.shown_status} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
