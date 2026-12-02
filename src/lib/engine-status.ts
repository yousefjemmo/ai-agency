import type { Sql } from "./db";

/** Is the agent engine running? It writes a heartbeat every 15 seconds. */
export async function engineStatus(sql: Sql) {
  const [r] = await sql`
    SELECT started_at, heartbeat_at, version, (heartbeat_at > now() - interval '60 seconds') AS online
    FROM engine_status WHERE id = 1`;
  return { online: Boolean(r?.online), startedAt: (r?.started_at as Date) ?? null, heartbeatAt: (r?.heartbeat_at as Date) ?? null };
}

export type AgentRow = {
  id: string; name: string; role: string; model: string; active: boolean; status: string;
  current_task_id: string | null; task_kind: string | null; task_project_id: string | null;
  task_project_title: string | null; last_tool: Record<string, unknown> | null; shown_status: string;
};

/** Agents with their status. If the engine is not running, nobody is working. */
export async function agentsWithStatus(sql: Sql): Promise<{ engine: Awaited<ReturnType<typeof engineStatus>>; agents: AgentRow[] }> {
  const [engine, agents] = await Promise.all([
    engineStatus(sql),
    sql`
      SELECT a.*, t.kind AS task_kind, t.project_id AS task_project_id, p.title AS task_project_title,
        (SELECT e.payload FROM events e WHERE e.actor = a.id AND e.type = 'tool_call' AND e.task_id = a.current_task_id
         ORDER BY e.id DESC LIMIT 1) AS last_tool
      FROM agents a
      LEFT JOIN tasks t ON t.id = a.current_task_id
      LEFT JOIN projects p ON p.id = t.project_id
      ORDER BY a.sort_order`,
  ]);
  return {
    engine,
    agents: agents.map((a) => ({
      ...(a as unknown as Omit<AgentRow, "shown_status">),
      shown_status: !a.active ? "not_hired" : engine.online ? a.status : "offline",
    })),
  };
}
