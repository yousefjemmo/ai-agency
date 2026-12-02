// Test stand-in for the `claude` command. It does NOT use AI: it follows a fixed
// script per agent, but talks to the REAL agency tool server and database (and
// the real renderer / PDF builder), and prints the same stream-json format as
// Claude Code. This tests the engine, permissions, hierarchy and data flow
// without spending subscription usage.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { appendFileSync } from "node:fs";

const argv = process.argv.slice(2);
const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
if (argv[0] === "--version") { console.log("0.0.0 (fake)"); process.exit(0); }

const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const prompt = arg("-p") ?? "";
const mcp = JSON.parse(arg("--mcp-config") ?? "{}").mcpServers.agency;
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ agent: mcp.env.AGENT_ID, argv }) + "\n");

const PITCH = `Liebes Team vom Testbetrieb,

Ihre Kundschaft schätzt Sie offensichtlich sehr: Die Bewertungen bei Google sprechen für sich. Wer heute aber online
nach Ihrem Angebot sucht, findet bei Ihnen nur einen kurzen Eintrag auf der Karte. Leistungen, Preise und Öffnungszeiten
sind auf einen Blick nicht zu sehen, und neue Kundinnen und Kunden entscheiden sich dann oft für einen Mitbewerber mit
eigener Website.

Eine eigene Website zeigt, was Sie besonders macht. Sie beantwortet die häufigsten Fragen schon vor dem ersten Anruf
und sorgt dafür, dass Sie bei Google besser gefunden werden. So gewinnen Sie neue Gäste, ohne dass Ihr Alltag
komplizierter wird.

Im beigefügten Entwurf sehen Sie, wie Ihre Website aussehen könnte: modern, übersichtlich und auf dem Smartphone
genauso gut lesbar wie am Computer. Schauen Sie ihn sich in Ruhe an. Wir freuen uns auf Ihre Meinung und
passen gern alles an Ihre Wünsche an.

Mit freundlichen Grüßen`;

const HTML = (photoId: string | null) => `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>
body{margin:0;font-family:Arial,sans-serif;color:#1f2937} header{display:flex;justify-content:space-between;padding:24px 48px;background:#0f172a;color:#fff}
.hero{padding:96px 48px;background:linear-gradient(135deg,#f97316,#fb7185);color:#fff} .hero h1{font-size:56px;margin:0}
section{padding:64px 48px} .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:24px} img{width:100%;height:320px;object-fit:cover}
@media (max-width:600px){header,section,.hero{padding:24px}.hero h1{font-size:32px}.grid{grid-template-columns:1fr}}
</style></head><body><header><b>Testbetrieb</b><nav>Leistungen · Über uns · Kontakt</nav></header>
<div class="hero"><h1>Willkommen beim Testbetrieb</h1><p>Ihr Ansprechpartner in Teststadt.</p></div>
<section><h2>Leistungen</h2><div class="grid"><div>Beratung</div><div>Service</div><div>Pflege</div></div></section>
${photoId ? `<section><img src="photo:${photoId}" alt="Foto"></section>` : ""}
<section><h2>Kontakt</h2><p>Teststraße 1, 12345 Teststadt</p></section><footer>Impressum · Datenschutz</footer></body></html>`;

async function main() {
  const mode = process.env.FAKE_MODE ?? "normal";
  if (mode === "limit") {
    out({ type: "result", subtype: "error", is_error: true, result: "Claude AI usage limit reached|1700000000" });
    process.exit(1);
  }
  if (mode === "fail") {
    out({ type: "result", subtype: "error_during_execution", is_error: true, result: "Something broke" });
    process.exit(1);
  }

  const client = new Client({ name: "fake", version: "0" });
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env, ...mcp.env } as Record<string, string> }));
  const tools = (await client.listTools()).tools.map((t) => t.name);
  let turns = 0;
  const call = async (name: string, args: Record<string, unknown>) => {
    turns++;
    out({ type: "assistant", message: { content: [{ type: "tool_use", name: `mcp__agency__${name}`, input: args }] } });
    const r = await client.callTool({ name, arguments: args });
    const content = r.content as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    if (r.isError) throw new Error(`${name}: ${text}`);
    return { text, images: content.filter((c) => c.type === "image").length };
  };
  const json = async (name: string, args: Record<string, unknown>) => JSON.parse((await call(name, args)).text);
  const fakeBuiltin = (name: string, input: Record<string, unknown>) => {
    turns++;
    out({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  };

  out({ type: "system", subtype: "init", tools });
  const agent = mcp.env.AGENT_ID as string;
  const blocks = prompt.split("--- Message #").slice(1);
  const pidOf = (b: string) => b.match(/project "[^"]*", id ([0-9a-f-]{36})/)?.[1];
  const taskPid = prompt.match(/"id": "([0-9a-f-]{36})"/)?.[1];

  if (agent === "ceo") {
    for (const b of blocks) {
      const pid = pidOf(b);
      if (b.includes("New business posted") && pid) {
        await call("delegate_to_team_leader", { project_id: pid, instructions: "Produce the full package for this business." });
        await call("reply_to_owner", { project_id: pid, body: "Got it. The team is working on this business now." });
      } else if (b.includes("(report)") && b.includes("Package ready") && pid) {
        const v = await call("view_design", { project_id: pid });
        if (!v.images) throw new Error("view_design returned no images");
        await call("present_for_approval", { project_id: pid, summary: "Design and pitch text are ready for you." });
        await call("reply_to_owner", { project_id: pid, body: "The package is ready in your approval screen." });
      } else if (b.includes("(escalation)")) {
        await call("reply_to_owner", { body: "A task failed; I am looking into it." });
      } else if (b.includes("(chat)")) {
        await call("reply_to_owner", { body: "Hello! How can I help?" });
      }
    }
  } else if (agent === "team_leader") {
    for (const b of blocks) {
      const pid = pidOf(b);
      if (!pid) continue;
      const taskId = b.match(/Task ([0-9a-f-]{36}) is ready/)?.[1];
      if (b.includes("(assignment)")) {
        await call("assign_task", { agent: "researcher", project_id: pid, kind: "research", instructions: "Find out whether this business has a website, and build a profile." });
      } else if (b.includes("Research report") && taskId) {
        await call("get_deliverable", { project_id: pid, kind: "research_report" });
        if (process.env.FAKE_TL_REVISE === "1" && !b.includes("v2")) {
          await call("review_work", { task_id: taskId, verdict: "revise", feedback: "Please also check Instagram." });
        } else {
          await call("review_work", { task_id: taskId, verdict: "accept" });
          if (process.env.FAKE_STOP_AFTER_RESEARCH !== "1") {
            await call("assign_task", { agent: "planner", project_id: pid, kind: "plan", instructions: "Write the design brief." });
          }
        }
      } else if (b.includes("Design brief") && taskId) {
        await call("review_work", { task_id: taskId, verdict: "accept" });
        await call("assign_task", { agent: "web_designer", project_id: pid, kind: "design", instructions: "Design the homepage from the brief." });
        await call("assign_task", { agent: "copywriter", project_id: pid, kind: "pitch", instructions: "Write the pitch text." });
      } else if ((b.includes("PDF design") || b.includes("Pitch text")) && taskId) {
        const tasks = await json("list_project_tasks", { project_id: pid }) as { kind: string; status: string }[];
        const ready = (k: string) => tasks.some((t) => t.kind === k && t.status === "under_review");
        const openReview = tasks.some((t) => t.kind === "review" && ["pending", "in_progress"].includes(t.status));
        if (ready("design") && ready("pitch") && !openReview) {
          await call("assign_task", { agent: "editor", project_id: pid, kind: "review", instructions: "Review design and pitch." });
        }
      } else if (b.includes("Review (") && taskId) {
        await call("review_work", { task_id: taskId, verdict: "accept" });
        const tasks = await json("list_project_tasks", { project_id: pid }) as { id: string; kind: string; status: string }[];
        for (const t of tasks.filter((t) => ["design", "pitch"].includes(t.kind) && t.status === "under_review")) {
          await call("review_work", { task_id: t.id, verdict: "accept" });
        }
        await call("submit_pricing_note", { project_id: pid, addons: [{ id: "menu_page", reason: "They have a menu" }, { id: "maintenance", reason: "Updates" }], notes: "Test" });
        await call("report_to_ceo", { project_id: pid, summary: "Package ready: research, design and pitch accepted, editor approved, pricing note written." });
      }
    }
  } else if (agent === "researcher") {
    if (process.env.FAKE_RESEARCHER_TRY_OWNER === "1") await call("reply_to_owner", { body: "hi owner" });
    if (process.env.FAKE_RESEARCHER_SKIP_SUBMIT !== "1") {
      fakeBuiltin("WebSearch", { query: "test business website" });
      fakeBuiltin("WebFetch", { url: "https://example.com/listing" });
      await call("log_progress", { note: "Checked directories" });
      await call("submit_research_report", { report: "Profile: ".padEnd(260, "x"), website_status: "none", sources: ["https://example.com/listing"] });
    }
  } else if (agent === "planner" && taskPid) {
    const photos = await json("list_photos", { project_id: taskPid }) as { id: string }[];
    if (photos[0]) {
      const v = await call("view_photo", { photo_id: photos[0].id });
      if (!v.images) throw new Error("view_photo returned no image");
    }
    await call("submit_design_brief", {
      brief: {
        style_summary: "Warm, modern and friendly design for a local business.",
        colors: { primary: "#f97316", secondary: "#0f172a", accent: "#fb7185", background: "#ffffff", text: "#1f2937" },
        fonts: { heading: "Poppins", body: "Inter" }, tone: "Freundlich, Sie-Form",
        navigation: ["Leistungen", "Über uns", "Kontakt"],
        sections: ["hero", "services", "about", "contact", "footer"].map((id) => ({
          id, title: id, purpose: "Purpose of " + id, content: "Inhalt für " + id, photo_ids: id === "about" && photos[0] ? [photos[0].id] : undefined,
        })),
        recommended_addons: [{ id: "menu_page", reason: "Menu online" }],
        notes_for_designer: "Use the photo in the about section.", notes_for_copywriter: "Mention the rating.",
      },
    });
  } else if (agent === "web_designer" && taskPid) {
    const photos = await json("list_photos", { project_id: taskPid }) as { id: string }[];
    const html = HTML(photos[0]?.id ?? null);
    const p = await call("preview_design", { html });
    if (!p.images) throw new Error("preview_design returned no images");
    await call("submit_design", { html, notes: "Warm orange design with photo." });
  } else if (agent === "copywriter" && taskPid) {
    await call("submit_pitch_text", { text: PITCH });
  } else if (agent === "editor" && taskPid) {
    const v = await call("view_design", { project_id: taskPid });
    if (!v.images || !v.text.includes("Willkommen")) throw new Error("view_design missing images or text");
    await call("get_deliverable", { project_id: taskPid, kind: "pitch_text" });
    await call("submit_review", { design_verdict: "approve", design_issues: [], pitch_verdict: "approve", pitch_issues: [], summary: "Looks good." });
  }

  out({ type: "result", subtype: "success", is_error: false, result: "done", num_turns: turns, duration_ms: 5 });
  await client.close();
}

main().catch((e) => {
  out({ type: "result", subtype: "error_during_execution", is_error: true, result: String(e.message ?? e) });
  process.exit(1);
});
