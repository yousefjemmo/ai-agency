import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { freshDb } from "./helpers";
import { canMessage } from "@/lib/hierarchy";
import { businessInputSchema, createBusinessWithProject, dedupeKey } from "@/lib/businesses";
import {
  actionGateBlocker, authorizeActionGate, decide, gateStates, rejectOpportunity, requestApproval,
} from "@/lib/approvals";
import { sendMessage } from "@/lib/messages";
import { oneTimeRange } from "@/lib/pricing";
import type { Pricing } from "@/lib/settings";

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => { ctx = await freshDb(); });
afterAll(async () => { await ctx?.drop(); });

const input = (over: Record<string, unknown> = {}) =>
  businessInputSchema.parse({ name: "Friseur Salon Aylin", city: "Essen", postalCode: "45127", category: "Hair salon", ...over });

async function addDeliverable(projectId: string, kind: string, version: number) {
  const [d] = await ctx.sql`
    INSERT INTO deliverables (project_id, kind, version, content, created_by)
    VALUES (${projectId}, ${kind}, ${version}, 'test', 'team_leader') RETURNING id`;
  return d.id as string;
}

describe("hierarchy", () => {
  it("lets the owner talk only to the CEO", () => {
    expect(canMessage("owner", "ceo")).toBe(true);
    expect(canMessage("owner", "team_leader")).toBe(false);
    expect(canMessage("researcher", "owner")).toBe(false);
    expect(canMessage("team_leader", "owner")).toBe(false);
    expect(canMessage("ceo", "owner")).toBe(true);
  });
  it("routes CEO → Team Leader → specialists", () => {
    expect(canMessage("ceo", "team_leader")).toBe(true);
    expect(canMessage("ceo", "researcher")).toBe(false);
    expect(canMessage("team_leader", "web_designer")).toBe(true);
    expect(canMessage("researcher", "ceo")).toBe(false);
    expect(canMessage("editor", "web_designer")).toBe(true);
  });
  it("is also enforced by the database", async () => {
    await expect(ctx.sql`INSERT INTO messages (sender, recipient, body) VALUES ('researcher', 'owner', 'hi')`).rejects.toThrow();
    await expect(sendMessage(ctx.sql, { from: "researcher", to: "owner", body: "hi" })).rejects.toThrow(/may not/);
  });
  it("keeps messages append-only", async () => {
    await sendMessage(ctx.sql, { from: "owner", to: "ceo", body: "hello" });
    await expect(ctx.sql`UPDATE messages SET body = 'changed'`).rejects.toThrow(/append-only/);
  });
});

describe("businesses", () => {
  it("normalises names for duplicate detection", () => {
    expect(dedupeKey("Salon Müller GmbH", "45127", "Essen")).toBe(dedupeKey("salon mueller", "45127", null));
    expect(dedupeKey("Café Rose", null, "Köln")).toBe(dedupeKey("Cafe  Rose", null, "Koeln"));
  });
  it("validates input", () => {
    expect(() => businessInputSchema.parse({ name: "X" })).toThrow();
    expect(() => businessInputSchema.parse({ name: "Shop", rating: "7" })).toThrow();
    expect(businessInputSchema.parse({ name: "Shop", rating: "4,6", reviewCount: "12" })).toMatchObject({ rating: 4.6, reviewCount: 12 });
    // Owner notes may be long (a whole pasted Google listing), up to 10,000 characters.
    expect(businessInputSchema.parse({ name: "Shop", ownerNotes: "x".repeat(9000) }).ownerNotes).toHaveLength(9000);
    expect(() => businessInputSchema.parse({ name: "Shop", ownerNotes: "x".repeat(10001) })).toThrow(/10,000/);
  });
  it("creates a business + project and rejects duplicates", async () => {
    const first = await createBusinessWithProject(ctx.sql, input());
    expect(first.ok).toBe(true);
    const dup = await createBusinessWithProject(ctx.sql, input({ name: "Friseur Salon Aylin GmbH" }));
    expect(dup.ok).toBe(false);
    const [m] = await ctx.sql`SELECT count(*)::int AS n FROM messages WHERE sender = 'owner' AND recipient = 'ceo' AND body LIKE 'New business%'`;
    expect(m.n).toBe(1);
  });
});

describe("approvals", () => {
  it("only the CEO can request approval, for matching deliverables", async () => {
    const r = await createBusinessWithProject(ctx.sql, input({ name: "Pizzeria Roma" }));
    if (!r.ok) throw new Error("setup");
    const pdf = await addDeliverable(r.projectId, "design_pdf", 1);
    await expect(requestApproval(ctx.sql, { projectId: r.projectId, gate: "design_pdf", deliverableId: pdf, requestedBy: "web_designer" }))
      .rejects.toThrow(/Only the CEO/);
    await expect(requestApproval(ctx.sql, { projectId: r.projectId, gate: "pitch_text", deliverableId: pdf, requestedBy: "ceo" }))
      .rejects.toThrow(/does not match/);
  });

  it("runs the full approve flow and blocks build/publish until allowed", async () => {
    const r = await createBusinessWithProject(ctx.sql, input({ name: "Bäckerei Schmidt", city: "Bochum", postalCode: "44787" }));
    if (!r.ok) throw new Error("setup");
    const p = r.projectId;
    const pdf1 = await addDeliverable(p, "design_pdf", 1);
    const text1 = await addDeliverable(p, "pitch_text", 1);

    // Can't build before approvals.
    await expect(authorizeActionGate(ctx.sql, p, "build_website")).rejects.toThrow(/Approve the latest PDF/);

    const reqPdf = await requestApproval(ctx.sql, { projectId: p, gate: "design_pdf", deliverableId: pdf1, requestedBy: "ceo" });
    const reqText = await requestApproval(ctx.sql, { projectId: p, gate: "pitch_text", deliverableId: text1, requestedBy: "ceo" });
    let [proj] = await ctx.sql`SELECT status FROM projects WHERE id = ${p}`;
    expect(proj.status).toBe("awaiting_owner_approval");

    // Changes requested need a comment.
    await expect(decide(ctx.sql, { requestId: reqPdf, decision: "changes_requested" })).rejects.toThrow(/describe/);
    await decide(ctx.sql, { requestId: reqPdf, decision: "changes_requested", comment: "Warmer colours please" });
    await expect(decide(ctx.sql, { requestId: reqPdf, decision: "approved" })).rejects.toThrow(/already decided/);
    await decide(ctx.sql, { requestId: reqText, decision: "approved" });
    [proj] = await ctx.sql`SELECT status FROM projects WHERE id = ${p}`;
    expect(proj.status).toBe("in_progress");

    // New PDF version, approved.
    const pdf2 = await addDeliverable(p, "design_pdf", 2);
    const reqPdf2 = await requestApproval(ctx.sql, { projectId: p, gate: "design_pdf", deliverableId: pdf2, requestedBy: "ceo" });
    await decide(ctx.sql, { requestId: reqPdf2, decision: "approved" });
    [proj] = await ctx.sql`SELECT status FROM projects WHERE id = ${p}`;
    expect(proj.status).toBe("approved");

    // Publish requires build first.
    await expect(authorizeActionGate(ctx.sql, p, "publish_website")).rejects.toThrow(/building the website first/);
    await authorizeActionGate(ctx.sql, p, "build_website", "Go ahead");
    await authorizeActionGate(ctx.sql, p, "publish_website");
    await expect(authorizeActionGate(ctx.sql, p, "publish_website")).rejects.toThrow(/Already/);

    // A newer, unapproved PDF makes the old approval stale.
    await addDeliverable(p, "design_pdf", 3);
    const states = await gateStates(ctx.sql, p);
    expect(states.design_pdf.current).toBe(false);

    // Decisions can never be edited or deleted.
    await expect(ctx.sql`UPDATE approval_decisions SET decision = 'rejected'`).rejects.toThrow(/append-only/);
    await expect(ctx.sql`DELETE FROM approval_decisions`).rejects.toThrow(/append-only/);
    const [h] = await ctx.sql`SELECT count(*)::int AS n FROM approval_decisions WHERE project_id = ${p}`;
    expect(h.n).toBe(5);
  });

  it("rejecting a business withdraws requests and blocks everything", async () => {
    const r = await createBusinessWithProject(ctx.sql, input({ name: "Kfz Werkstatt Yilmaz" }));
    if (!r.ok) throw new Error("setup");
    const pdf = await addDeliverable(r.projectId, "design_pdf", 1);
    await requestApproval(ctx.sql, { projectId: r.projectId, gate: "design_pdf", deliverableId: pdf, requestedBy: "ceo" });
    await rejectOpportunity(ctx.sql, r.projectId, "Not a fit");
    const [proj] = await ctx.sql`SELECT status FROM projects WHERE id = ${r.projectId}`;
    expect(proj.status).toBe("rejected");
    const [open] = await ctx.sql`SELECT count(*)::int AS n FROM approval_requests WHERE project_id = ${r.projectId} AND status = 'pending'`;
    expect(open.n).toBe(0);
    expect(actionGateBlocker("build_website", await gateStates(ctx.sql, r.projectId))).toMatch(/rejected/);
    await expect(requestApproval(ctx.sql, { projectId: r.projectId, gate: "design_pdf", deliverableId: pdf, requestedBy: "ceo" }))
      .rejects.toThrow(/rejected/);
  });
});

describe("pricing", () => {
  const p: Pricing = {
    basePrice: 250, vatMode: "undecided", vatRate: 19,
    addons: [
      { id: "menu", name: "Menu", price: 50, priceMax: null, unit: "one-time" },
      { id: "booking", name: "Booking", price: 80, priceMax: 150, unit: "one-time" },
      { id: "page", name: "Page", price: 50, priceMax: null, unit: "each" },
      { id: "maint", name: "Maintenance", price: 20, priceMax: 40, unit: "per month" },
    ],
  };
  it("adds one-time add-ons and ignores monthly ones", () => {
    const r = oneTimeRange(p, [{ id: "menu" }, { id: "booking" }, { id: "page", qty: 2 }, { id: "maint" }]);
    expect(r.min).toBe(480);
    expect(r.max).toBe(550);
    expect(r.grossMin).toBe(571.2);
  });
  it("hides gross for Kleinunternehmer", () => {
    expect(oneTimeRange({ ...p, vatMode: "kleinunternehmer" }, []).grossMin).toBeNull();
  });
});
