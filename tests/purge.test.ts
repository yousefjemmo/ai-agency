import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { freshDb } from "./helpers";
import { businessInputSchema, createBusinessWithProject } from "@/lib/businesses";
import { rejectOpportunity, requestApproval } from "@/lib/approvals";
import { purgeProject } from "@/lib/purge";
import { resolveStored, writeStored } from "@/lib/files";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
  process.env.FILES_DIR = mkdtempSync(path.join(tmpdir(), "purge-"));
}, 60_000);
afterAll(async () => { await ctx?.drop(); });

describe("erasing a business (GDPR)", () => {
  it("removes every trace of the business, and only that business", async () => {
    const mk = async (name: string) => {
      const r = await createBusinessWithProject(ctx.sql, businessInputSchema.parse({ name, city: "Essen", phone: "0201 123" }));
      if (!r.ok) throw new Error("setup");
      return r.projectId;
    };
    const keep = await mk("Bleibt Bestehen");
    const pid = await mk("Salon Löschmich");
    const rel = await writeStored(`projects/${pid}/photos/a.jpg`, Buffer.from("x"));
    await ctx.sql`INSERT INTO photos (project_id, file_path, mime_type, size_bytes) VALUES (${pid}, ${rel}, 'image/jpeg', 1)`;
    const [d] = await ctx.sql`INSERT INTO deliverables (project_id, kind, version, content, created_by)
                              VALUES (${pid}, 'pitch_text', 1, 'Hallo Salon Löschmich', 'copywriter') RETURNING id`;
    const [t] = await ctx.sql`INSERT INTO tasks (project_id, agent_id, assigned_by, kind, status) VALUES (${pid}, 'researcher', 'team_leader', 'research', 'completed') RETURNING id`;
    await ctx.sql`INSERT INTO agent_runs (task_id, agent_id, model, status) VALUES (${t.id}, 'researcher', 'sonnet', 'succeeded')`;
    await requestApproval(ctx.sql, { projectId: pid, gate: "pitch_text", deliverableId: d.id, requestedBy: "ceo" });
    await rejectOpportunity(ctx.sql, pid, "Bitte löschen");

    await expect(purgeProject(ctx.sql, pid, "wrong name")).rejects.toThrow(/does not match/);
    await purgeProject(ctx.sql, pid, "Salon Löschmich");

    const [proj] = await ctx.sql`SELECT count(*)::int AS n FROM projects WHERE id = ${pid}`;
    expect(proj.n).toBe(0);
    for (const table of ["deliverables", "photos", "tasks", "approval_requests", "approval_decisions", "messages", "events"]) {
      const [r] = await ctx.sql.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE project_id = $1`, [pid]);
      expect(r.n, table).toBe(0);
    }
    const [b] = await ctx.sql`SELECT count(*)::int AS n FROM businesses WHERE name = 'Salon Löschmich'`;
    expect(b.n).toBe(0);
    const [msg] = await ctx.sql`SELECT count(*)::int AS n FROM messages WHERE body LIKE '%Löschmich%'`;
    expect(msg.n).toBe(0);
    expect(existsSync(resolveStored(`projects/${pid}`))).toBe(false);
    // The other business is untouched, and history is still protected afterwards.
    const [k] = await ctx.sql`SELECT count(*)::int AS n FROM messages WHERE project_id = ${keep}`;
    expect(k.n).toBe(1);
    await expect(ctx.sql`DELETE FROM messages WHERE project_id = ${keep}`).rejects.toThrow(/append-only/);
    const [log] = await ctx.sql`SELECT payload FROM events WHERE type = 'business_erased'`;
    expect(JSON.stringify(log.payload)).not.toContain("Löschmich");
  });
});
