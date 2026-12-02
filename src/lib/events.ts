import type { Sql, Tx } from "./db";

export async function logEvent(
  sql: Sql | Tx,
  e: { actor: string; type: string; projectId?: string | null; taskId?: string | null; payload?: Record<string, unknown> },
) {
  await sql`
    INSERT INTO events (actor, type, project_id, task_id, payload)
    VALUES (${e.actor}, ${e.type}, ${e.projectId ?? null}, ${e.taskId ?? null}, ${sql.json((e.payload ?? {}) as never)})`;
}
