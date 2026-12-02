// Permanently deletes everything about one business (GDPR "right to erasure").
// History tables are normally append-only; this is the only code path that may
// delete from them, and only for the business being erased.
import { rm } from "node:fs/promises";
import type { Sql } from "./db";
import { resolveStored } from "./files";
import { logEvent } from "./events";

export async function purgeProject(sql: Sql, projectId: string, confirmName: string) {
  const [p] = await sql`
    SELECT p.id, p.business_id, b.name FROM projects p JOIN businesses b ON b.id = p.business_id WHERE p.id = ${projectId}`;
  if (!p) throw new Error("Project not found.");
  if (confirmName.trim() !== p.name) throw new Error("The name you typed does not match the business name.");
  const running = await sql`SELECT 1 FROM tasks WHERE project_id = ${projectId} AND status = 'in_progress' LIMIT 1`;
  if (running.length) throw new Error("An agent is working on this business right now. Try again in a few minutes.");

  await sql.begin(async (tx) => {
    // Disable the append-only triggers for this transaction only (requires the database owner role).
    await tx.unsafe("SET LOCAL session_replication_role = replica");
    const taskIds = (await tx`SELECT id FROM tasks WHERE project_id = ${projectId}`).map((t) => t.id as string);
    if (taskIds.length) {
      await tx`DELETE FROM agent_runs WHERE task_id IN ${tx(taskIds)}`;
      await tx`DELETE FROM events WHERE task_id IN ${tx(taskIds)}`;
    }
    await tx`UPDATE agents SET current_task_id = NULL WHERE current_task_id IN (SELECT id FROM tasks WHERE project_id = ${projectId})`;
    await tx`DELETE FROM events WHERE project_id = ${projectId}`;
    await tx`DELETE FROM messages WHERE project_id = ${projectId}`;
    await tx`DELETE FROM approval_decisions WHERE project_id = ${projectId}`;
    await tx`DELETE FROM approval_requests WHERE project_id = ${projectId}`;
    await tx`DELETE FROM deliverables WHERE project_id = ${projectId}`;
    await tx`DELETE FROM photos WHERE project_id = ${projectId}`;
    await tx`DELETE FROM tasks WHERE project_id = ${projectId}`;
    await tx`DELETE FROM projects WHERE id = ${projectId}`;
    await tx`DELETE FROM businesses WHERE id = ${p.business_id}`;
  });
  await rm(resolveStored(`projects/${projectId}`), { recursive: true, force: true });
  // Record that an erasure happened, without any personal data.
  await logEvent(sql, { actor: "owner", type: "business_erased" });
}
