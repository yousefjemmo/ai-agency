import type { Sql, Tx } from "./db";
import { canMessage, type Party } from "./hierarchy";

export type MessageKind =
  | "chat" | "assignment" | "report" | "correction_request" | "progress" | "escalation" | "meeting" | "system";

export class RoutingError extends Error {}

export async function sendMessage(
  sql: Sql | Tx,
  m: { from: Party; to: Party; body: string; kind?: MessageKind; projectId?: string | null },
) {
  if (!canMessage(m.from, m.to)) throw new RoutingError(`${m.from} may not message ${m.to}`);
  const body = m.body.trim();
  if (!body) throw new Error("Message is empty");
  const [row] = await sql`
    INSERT INTO messages (sender, recipient, kind, body, project_id)
    VALUES (${m.from}, ${m.to}, ${m.kind ?? "chat"}, ${body}, ${m.projectId ?? null})
    RETURNING id, created_at`;
  return row;
}
