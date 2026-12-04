import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { freshDb } from "./helpers";
import { runTool } from "@/agents/tools";
import { businessInputSchema, createBusinessWithProject } from "@/lib/businesses";

// A stand-in for the Google Maps Scraper Kit engine v2.3.2, following its real API
// (engine/serve.py): Host must be localhost, POST /api/v1/jobs, GET status, GET download?format=json.
const ROWS = [
  { title: "Friseur Aylin", category: "Friseursalon", address: "Hauptstr. 1, 56068 Koblenz", phone: "0261 1", website: "", review_rating: "4.8", review_count: "120", link: "https://maps.google.com/?cid=1", status: "Geöffnet" },
  { title: "Salon Schnitt", category: "Friseursalon", address: "Löhrstr. 5, 56068 Koblenz", phone: "0261 2", website: "https://www.facebook.com/schnitt", review_rating: "4.2", review_count: "40", link: "https://maps.google.com/?cid=2", status: "" },
  { title: "Haarwerk GmbH", category: "Friseursalon", address: "Markt 3, 56068 Koblenz", phone: "0261 3", website: "https://haarwerk.de", review_rating: "4.9", review_count: "300", link: "https://maps.google.com/?cid=3", status: "" },
  { title: "Alter Salon", category: "Friseursalon", address: "Weg 9, 56068 Koblenz", phone: "", website: "", review_rating: "3.9", review_count: "8", link: "https://maps.google.com/?cid=4", status: "Dauerhaft geschlossen" },
  { title: "Bekannter Friseur", category: "Friseursalon", address: "Altstadt 2, 56068 Koblenz", phone: "", website: "", review_rating: "4.0", review_count: "10", link: "https://maps.google.com/?cid=5", status: "" },
];

let server: http.Server;
const seenHosts: string[] = [];
let polls = 0;
let ctx: Awaited<ReturnType<typeof freshDb>>;

beforeAll(async () => {
  ctx = await freshDb();
  server = http.createServer((req, res) => {
    seenHosts.push(req.headers.host ?? "");
    const json = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return json(421, { code: 421, message: "this engine answers to localhost only" });
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/api/v1/cities") return json(200, [{ label: "Koblenz, Rheinland-Pfalz, DE", lat: 50.356, lon: 7.588, country: "DE" }]);
    if (req.method === "POST" && url.pathname === "/api/v1/jobs") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const b = JSON.parse(body);
        if (!b.name || !b.keywords?.length || !b.lang || !b.max_time) return json(422, { code: 422, message: "missing field" });
        if (b.email !== false || b.socials !== false) return json(422, { code: 422, message: "test expects no emails/socials" });
        json(201, { id: "11111111-2222-3333-4444-555555555555" });
      });
      return;
    }
    if (url.pathname === "/api/v1/jobs/11111111-2222-3333-4444-555555555555") {
      polls++;
      return json(200, { ID: "x", Status: polls < 2 ? "working" : "ok", Progress: { places: 5, percent: polls < 2 ? 50 : 100 } });
    }
    if (url.pathname === "/api/v1/jobs/11111111-2222-3333-4444-555555555555/download") return json(200, ROWS);
    if (url.pathname === "/api/v1/jobs") return json(200, null);
    json(404, { message: "not found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.SCRAPER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  await ctx?.drop();
});

describe("Searcher (with a stand-in scraper engine)", () => {
  it("finds businesses without a website and puts only new ones on the Leads list", async () => {
    // A business the owner already has must not come back as a lead.
    await createBusinessWithProject(ctx.sql, businessInputSchema.parse({ name: "Bekannter Friseur", postalCode: "56068", city: "Koblenz" }));
    const [t] = await ctx.sql`
      INSERT INTO tasks (agent_id, assigned_by, kind, instructions, status)
      VALUES ('searcher', 'team_leader', 'search', 'Find hair salons in Koblenz', 'in_progress') RETURNING id`;
    const tool = (name: string, args: Record<string, unknown>) => runTool({ sql: ctx.sql, agentId: "searcher", taskId: t.id }, name, args);

    const started = await tool("start_maps_search", { keyword: "Friseur", city: "Koblenz", max_results: 40 }) as { search_id: string };
    expect(started.search_id).toMatch(/[0-9a-f-]{36}/);
    expect(seenHosts.every((h) => h.startsWith("localhost:"))).toBe(true);

    const result = await tool("check_maps_search", { search_id: started.search_id }) as Record<string, any>;
    expect(result).toMatchObject({ status: "done", places_found: 5, without_website: 3, new_leads_saved: 2, skipped_already_known: 1 });

    const leads = await ctx.sql`SELECT name, website_kind, postal_code, city, rating, review_count FROM leads ORDER BY name`;
    expect(leads.map((l) => `${l.name}:${l.website_kind}`)).toEqual(["Friseur Aylin:none", "Salon Schnitt:social_only"]);
    expect(leads[0]).toMatchObject({ postal_code: "56068", city: "Koblenz", review_count: 120 });

    // Running the same search again adds nothing new.
    const again = await tool("check_maps_search", { search_id: started.search_id }) as Record<string, any>;
    expect(again.status).toBe("done");

    const report = await tool("submit_search_report", { summary: "Searched Friseur in Koblenz." });
    expect(report).toContain("2 new lead(s)");
    const [task] = await ctx.sql`SELECT status FROM tasks WHERE id = ${t.id}`;
    expect(task.status).toBe("under_review");
  }, 60_000);

  it("enforces the daily search limit and the permissions", async () => {
    process.env.SCRAPER_MAX_SEARCHES_PER_DAY = "1";
    const [t] = await ctx.sql`
      INSERT INTO tasks (agent_id, assigned_by, kind, instructions, status)
      VALUES ('searcher', 'team_leader', 'search', 'More', 'in_progress') RETURNING id`;
    await expect(runTool({ sql: ctx.sql, agentId: "searcher", taskId: t.id }, "start_maps_search", { keyword: "Bäckerei", city: "Koblenz", max_results: 20 }))
      .rejects.toThrow(/Daily search limit/);
    delete process.env.SCRAPER_MAX_SEARCHES_PER_DAY;
    // Only the Searcher may search; the Researcher may not.
    await expect(runTool({ sql: ctx.sql, agentId: "researcher", taskId: null }, "start_maps_search", { keyword: "x x", city: "Koblenz", max_results: 20 }))
      .rejects.toThrow(/not allowed/);
    // The CEO's request goes to the Team Leader, never straight to the Searcher.
    await runTool({ sql: ctx.sql, agentId: "ceo", taskId: null }, "request_lead_search", { what: "Friseure", where: "Koblenz", how_many: 10 });
    const [m] = await ctx.sql`SELECT recipient, kind FROM messages WHERE sender = 'ceo' ORDER BY id DESC LIMIT 1`;
    expect(m).toMatchObject({ recipient: "team_leader", kind: "assignment" });
    // The Team Leader can assign a search without a project.
    const assigned = await runTool({ sql: ctx.sql, agentId: "team_leader", taskId: null }, "assign_task",
      { agent: "searcher", kind: "search", instructions: "Find about 10 hair salons in Koblenz" }) as { task_id: string };
    expect(assigned.task_id).toMatch(/[0-9a-f-]{36}/);
  });
});
