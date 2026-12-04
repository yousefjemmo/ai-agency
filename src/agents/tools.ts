// The agency tools. Agents can only change company data through these
// functions, and every function checks who is calling.
import { z } from "zod";
import type { Sql } from "@/lib/db";
import { canMessage, type Party } from "@/lib/hierarchy";
import { logEvent } from "@/lib/events";
import { sendMessage } from "@/lib/messages";
import { AGENCY_TOOLS, ASSIGNABLE_KINDS, isAgentId, type AgentId } from "./roster";
import { requestApproval } from "@/lib/approvals";
import { readStored, writeStored } from "@/lib/files";
import { getBranding, getPricing } from "@/lib/settings";
import { formatEur, oneTimeRange, vatExplanation } from "@/lib/pricing";
import { buildProposalPdf, photoIdsIn, photoThumbnail, renderMockup, type PhotoRef } from "./render";
import { createSearchJob, findCity, jobRows, jobStatus, rowToCandidate, ScraperError } from "@/lib/scraper";

const MAX_RESULTS_PER_SEARCH = () => Number(process.env.SCRAPER_MAX_RESULTS_PER_SEARCH) || 60;
const MAX_SEARCHES_PER_DAY = () => Number(process.env.SCRAPER_MAX_SEARCHES_PER_DAY) || 6;

export class ToolError extends Error {}

/** A tool result that includes images (screenshots, photos) for the agent to look at. */
export class ImageResult {
  constructor(public text: string, public images: { data: string; mimeType: string; label: string }[]) {}
}

export type ToolContext = { sql: Sql; agentId: AgentId; taskId: string | null };

const uuid = z.string().uuid();
const MAX_REVISIONS = 2;
const MAX_PREVIEWS_PER_TASK = 8;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour like #1a2b3c");
const SECTION_IDS = ["hero", "services", "about", "menu_prices", "gallery", "reviews", "opening_hours", "contact",
  "map_directions", "team", "faq", "booking", "footer", "other"] as const;

const briefSchema = z.object({
  style_summary: z.string().min(20).max(1500),
  colors: z.object({ primary: hex, secondary: hex, accent: hex, background: hex, text: hex }),
  fonts: z.object({ heading: z.string().min(2).max(60), body: z.string().min(2).max(60) }),
  tone: z.string().min(5).max(500),
  navigation: z.array(z.string().min(1).max(40)).min(2).max(8),
  sections: z.array(z.object({
    id: z.enum(SECTION_IDS),
    title: z.string().min(1).max(120),
    purpose: z.string().min(5).max(500),
    content: z.string().min(10).max(4000),
    photo_ids: z.array(uuid).max(12).optional(),
  })).min(4).max(14),
  recommended_addons: z.array(z.object({
    id: z.string(), qty: z.number().int().min(1).max(20).optional(), reason: z.string().min(5).max(400),
  })).max(12),
  notes_for_designer: z.string().max(3000),
  notes_for_copywriter: z.string().max(3000),
});

// ---------------------------------------------------------------------------
// Tool definitions (input schemas + descriptions). The MCP server registers
// only the ones the calling agent is allowed to use.
// ---------------------------------------------------------------------------
export const TOOL_DEFS = {
  get_project: {
    description: "Get a project: business details, status, deliverables and open tasks.",
    input: { project_id: uuid },
  },
  list_projects: {
    description: "List projects, newest first. Optionally filter by status.",
    input: {
      status: z.enum(["pending", "assigned", "in_progress", "under_review", "completed",
        "awaiting_owner_approval", "approved", "rejected"]).optional(),
    },
  },
  get_deliverable: {
    description: "Read a deliverable (newest version unless a version is given).",
    input: {
      project_id: uuid,
      kind: z.enum(["research_report", "design_brief", "design_pdf", "pitch_text", "pricing_note", "editor_review"]),
      version: z.number().int().positive().optional(),
    },
  },
  send_message: {
    description: "Send a message to a colleague you are allowed to talk to (follows the company hierarchy).",
    input: {
      to: z.string(),
      body: z.string().min(1).max(4000),
      project_id: uuid.optional(),
      kind: z.enum(["chat", "progress", "escalation", "meeting"]).optional(),
    },
  },
  log_progress: {
    description: "Record a short progress note for the activity log (e.g. 'Checking Facebook page').",
    input: { note: z.string().min(1).max(300) },
  },
  reply_to_owner: {
    description: "CEO only: send a message to the owner.",
    input: { body: z.string().min(1).max(4000), project_id: uuid.optional() },
  },
  delegate_to_team_leader: {
    description: "CEO only: hand a project to the Team Leader with instructions.",
    input: { project_id: uuid, instructions: z.string().min(10).max(4000) },
  },
  assign_task: {
    description: "Team Leader only: assign a task to a specialist. project_id is required, except for 'search' tasks.",
    input: {
      agent: z.string(),
      project_id: uuid.optional(),
      kind: z.string(),
      instructions: z.string().min(10).max(4000),
    },
  },
  list_project_tasks: {
    description: "Team Leader only: list all tasks of a project with their status.",
    input: { project_id: uuid },
  },
  review_work: {
    description: "Team Leader only: accept a specialist's submitted task, or send it back for revision with specific feedback.",
    input: {
      task_id: uuid,
      verdict: z.enum(["accept", "revise"]),
      feedback: z.string().max(4000).optional(),
    },
  },
  report_to_ceo: {
    description: "Team Leader only: send the CEO a consolidated report about a project.",
    input: { project_id: uuid, summary: z.string().min(20).max(6000) },
  },
  list_photos: {
    description: "List the photos the owner uploaded for a project (id, size, orientation). Use them in designs as src=\"photo:<id>\".",
    input: { project_id: uuid },
  },
  view_photo: {
    description: "Look at one uploaded photo (returns a small image).",
    input: { photo_id: uuid },
  },
  submit_design_brief: {
    description: "Planner only: submit the website design brief for your current task. All website text in German. Ends the task.",
    input: { brief: briefSchema },
  },
  get_previous_design_html: {
    description: "Web Designer only: get the HTML of the newest submitted design for a project (to revise it).",
    input: { project_id: uuid },
  },
  preview_design: {
    description: "Web Designer only: render your HTML mockup and look at desktop and mobile screenshots before submitting. " +
      "Max 8 previews per task.",
    input: { html: z.string().min(200).max(120_000) },
  },
  submit_design: {
    description: "Web Designer only: submit the final HTML mockup. It is rendered into the PDF proposal. Ends the task.",
    input: { html: z.string().min(200).max(120_000), notes: z.string().min(10).max(3000) },
  },
  submit_pitch_text: {
    description: "Copywriter only: submit the German pitch text (about 120-200 words) for your current task. Ends the task.",
    input: { text: z.string().min(300).max(2500) },
  },
  view_design: {
    description: "See the newest (or a given version of a) submitted design: screenshots plus all visible text.",
    input: { project_id: uuid, version: z.number().int().positive().optional() },
  },
  submit_review: {
    description: "Editor only: submit your review of the newest design and pitch text. Ends the task.",
    input: {
      design_verdict: z.enum(["approve", "changes_needed"]),
      design_issues: z.array(z.string().min(5).max(600)).max(30),
      pitch_verdict: z.enum(["approve", "changes_needed", "not_reviewed"]),
      pitch_issues: z.array(z.string().min(5).max(600)).max(30),
      summary: z.string().min(10).max(2000),
    },
  },
  submit_pricing_note: {
    description: "Team Leader only: write the internal pricing note for the owner. Pick add-ons by id from the owner's " +
      "price list (get it with get_project → pricing). Prices are calculated automatically.",
    input: {
      project_id: uuid,
      addons: z.array(z.object({ id: z.string(), qty: z.number().int().min(1).max(20).optional(), reason: z.string().min(5).max(400) })).max(12),
      notes: z.string().max(2000),
    },
  },
  present_for_approval: {
    description: "CEO only: present the finished design PDF and pitch text in the owner's approval screen.",
    input: { project_id: uuid, summary: z.string().min(10).max(2000) },
  },
  request_lead_search: {
    description: "CEO only: ask the Team Leader to have the Searcher find businesses without a website on Google Maps.",
    input: {
      what: z.string().min(2).max(200),
      where: z.string().min(2).max(200),
      how_many: z.number().int().min(1).max(60),
      notes: z.string().max(2000).optional(),
    },
  },
  start_maps_search: {
    description: "Searcher only: start a Google Maps search (German search term + city). Returns a search_id.",
    input: {
      keyword: z.string().min(2).max(100),
      city: z.string().min(2).max(100),
      max_results: z.number().int().min(10).max(120),
    },
  },
  check_maps_search: {
    description: "Searcher only: check a running search; waits up to ~45 s. When done, new leads are saved for the owner.",
    input: { search_id: uuid },
  },
  submit_search_report: {
    description: "Searcher only: report the results of your search task to the Team Leader. Ends the task.",
    input: { summary: z.string().min(10).max(3000) },
  },
  submit_research_report: {
    description: "Researcher only: submit the research report for your current task. Ends the task.",
    input: {
      report: z.string().min(200).max(30000),
      website_status: z.enum(["none", "has_website", "broken", "unclear"]),
      website_url: z.string().url().optional(),
      sources: z.array(z.string().url()).min(1).max(50),
    },
  },
} as const;

export type ToolName = keyof typeof TOOL_DEFS;

export function allowedTools(agent: AgentId): ToolName[] {
  return AGENCY_TOOLS[agent].filter((t): t is ToolName => t in TOOL_DEFS);
}

// ---------------------------------------------------------------------------
// Implementations
// ---------------------------------------------------------------------------
type Args = Record<string, unknown>;

export async function runTool(ctx: ToolContext, name: string, rawArgs: Args): Promise<unknown> {
  if (!(name in TOOL_DEFS)) throw new ToolError(`Unknown tool ${name}`);
  const tool = name as ToolName;
  if (!allowedTools(ctx.agentId).includes(tool)) {
    await logEvent(ctx.sql, { actor: ctx.agentId, type: "tool_denied", taskId: ctx.taskId, payload: { tool } });
    throw new ToolError(`${ctx.agentId} is not allowed to use ${tool}`);
  }
  const args = z.object(TOOL_DEFS[tool].input as z.ZodRawShape).parse(rawArgs) as Args;
  const fn = IMPL[tool] as (ctx: ToolContext, a: Args) => Promise<unknown>;
  return fn(ctx, args);
}

async function projectExists(sql: Sql, id: string) {
  const [p] = await sql`SELECT id, status, title FROM projects WHERE id = ${id}`;
  if (!p) throw new ToolError(`Project ${id} not found`);
  return p;
}

async function setProjectStatus(sql: Sql, projectId: string, status: string, onlyFrom: string[]) {
  await sql`UPDATE projects SET status = ${status}, updated_at = now()
            WHERE id = ${projectId} AND status IN ${sql(onlyFrom)}`;
}

async function currentTask(ctx: ToolContext) {
  if (!ctx.taskId) throw new ToolError("This tool can only be used while working on an assigned task.");
  const [t] = await ctx.sql`SELECT * FROM tasks WHERE id = ${ctx.taskId}`;
  if (!t || t.agent_id !== ctx.agentId) throw new ToolError("Task not found for this agent.");
  return t;
}

const IMPL: { [K in ToolName]: (ctx: ToolContext, a: any) => Promise<unknown> } = {
  async get_project({ sql }, { project_id }) {
    const [p] = await sql`
      SELECT p.id, p.title, p.status, p.created_at, b.name, b.category, b.city, b.postal_code, b.address,
             b.maps_url, b.phone, b.email, b.opening_hours, b.rating AS google_rating, b.review_count AS google_review_count, b.website_status,
             b.website_url, b.listed_website, b.owner_notes, b.research_notes
      FROM projects p JOIN businesses b ON b.id = p.business_id WHERE p.id = ${project_id}`;
    if (!p) throw new ToolError(`Project ${project_id} not found`);
    const deliverables = await sql`
      SELECT kind, max(version)::int AS latest_version FROM deliverables WHERE project_id = ${project_id} GROUP BY kind`;
    const tasks = await sql`
      SELECT id, agent_id, kind, status, created_at FROM tasks
      WHERE project_id = ${project_id} AND kind <> 'inbox' ORDER BY created_at`;
    const gates = await sql`
      SELECT gate, decision, comment, decided_at FROM approval_decisions WHERE project_id = ${project_id} ORDER BY id`;
    const photos = await sql`SELECT count(*)::int AS n FROM photos WHERE project_id = ${project_id}`;
    const pricing = await getPricing(sql);
    const branding = await getBranding(sql);
    return {
      project: p, deliverables, tasks, owner_decisions: gates, photos_uploaded: photos[0].n,
      pricing: { base_price: pricing.basePrice, addons: pricing.addons },
      // The owner's agency (for signing texts). "Ihre Agentur" means it is not set yet.
      agency: branding.agencyName === "Ihre Agentur" ? null
        : { name: branding.agencyName, email: branding.email || null, phone: branding.phone || null, website: branding.website || null },
    };
  },

  async list_projects({ sql }, { status }) {
    return sql`
      SELECT p.id, p.title, p.status, b.category, b.website_status, p.updated_at
      FROM projects p JOIN businesses b ON b.id = p.business_id
      WHERE ${status ? sql`p.status = ${status}` : sql`true`}
      ORDER BY p.created_at DESC LIMIT 50`;
  },

  async get_deliverable({ sql }, { project_id, kind, version }) {
    const [d] = await sql`
      SELECT kind, version, content, file_path, created_by, created_at FROM deliverables
      WHERE project_id = ${project_id} AND kind = ${kind}
        AND ${version ? sql`version = ${version}` : sql`true`}
      ORDER BY version DESC LIMIT 1`;
    if (!d) throw new ToolError(`No ${kind} for this project yet`);
    return d;
  },

  async send_message(ctx, { to, body, project_id, kind }) {
    if (!canMessage(ctx.agentId as Party, to as Party)) {
      throw new ToolError(`${ctx.agentId} may not message ${to}. Follow the hierarchy.`);
    }
    if (to === "owner") throw new ToolError("Use reply_to_owner.");
    if (project_id) await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: ctx.agentId, to: to as Party, body, kind: kind ?? "chat", projectId: project_id ?? null });
    await logEvent(ctx.sql, {
      actor: ctx.agentId, type: "message_sent", projectId: project_id ?? null, taskId: ctx.taskId, payload: { to },
    });
    return "sent";
  },

  async log_progress(ctx, { note }) {
    const t = ctx.taskId ? await ctx.sql`SELECT project_id FROM tasks WHERE id = ${ctx.taskId}` : [];
    await logEvent(ctx.sql, {
      actor: ctx.agentId, type: "progress", taskId: ctx.taskId, projectId: t[0]?.project_id ?? null, payload: { note },
    });
    return "logged";
  },

  async reply_to_owner(ctx, { body, project_id }) {
    if (project_id) await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: "ceo", to: "owner", body, projectId: project_id ?? null });
    await logEvent(ctx.sql, { actor: "ceo", type: "message_sent", projectId: project_id ?? null, taskId: ctx.taskId, payload: { to: "owner" } });
    return "sent to owner";
  },

  async delegate_to_team_leader(ctx, { project_id, instructions }) {
    const p = await projectExists(ctx.sql, project_id);
    if (p.status === "rejected") throw new ToolError("The owner rejected this business. Do not start work on it.");
    await sendMessage(ctx.sql, { from: "ceo", to: "team_leader", kind: "assignment", body: instructions, projectId: project_id });
    await setProjectStatus(ctx.sql, project_id, "assigned", ["pending"]);
    await logEvent(ctx.sql, { actor: "ceo", type: "delegated", projectId: project_id, taskId: ctx.taskId, payload: { to: "team_leader" } });
    return "delegated to the Team Leader";
  },

  async assign_task(ctx, { agent, project_id, kind, instructions }) {
    if (!isAgentId(agent)) throw new ToolError(`Unknown agent ${agent}`);
    const kinds = ASSIGNABLE_KINDS[agent];
    if (!kinds) throw new ToolError(`${agent} cannot receive tasks from the Team Leader.`);
    const [a] = await ctx.sql`SELECT active FROM agents WHERE id = ${agent}`;
    if (!a?.active) throw new ToolError(`${agent} is not hired yet (starts in a later build phase).`);
    if (!kinds.includes(kind)) throw new ToolError(`${agent} can do: ${kinds.join(", ")}`);
    if (kind === "search") {
      const [t] = await ctx.sql`
        INSERT INTO tasks (agent_id, assigned_by, kind, instructions, status)
        VALUES (${agent}, 'team_leader', 'search', ${instructions}, 'pending') RETURNING id`;
      await sendMessage(ctx.sql, { from: "team_leader", to: agent, kind: "assignment", body: `New search task ${t.id}: ${instructions}` });
      await logEvent(ctx.sql, { actor: "team_leader", type: "task_assigned", taskId: t.id, payload: { agent, kind } });
      return { task_id: t.id };
    }
    if (!project_id) throw new ToolError("project_id is required for this kind of task.");
    const p = await projectExists(ctx.sql, project_id);
    if (p.status === "rejected") throw new ToolError("The owner rejected this business.");
    const needs: Record<string, string[]> = { plan: ["research_report"], design: ["design_brief"], pitch: ["design_brief"], review: ["design_pdf", "pitch_text"] };
    for (const k of needs[kind] ?? []) {
      const [has] = await ctx.sql`SELECT 1 FROM deliverables WHERE project_id = ${project_id} AND kind = ${k} LIMIT 1`;
      if (!has) throw new ToolError(`A ${kind} task needs a ${k.replace("_", " ")} first.`);
    }
    const open = await ctx.sql`
      SELECT id FROM tasks WHERE project_id = ${project_id} AND agent_id = ${agent} AND kind = ${kind}
        AND status IN ('pending', 'assigned', 'in_progress', 'under_review')`;
    if (open.length) throw new ToolError(`There is already an open ${kind} task (${open[0].id}).`);
    const [t] = await ctx.sql`
      INSERT INTO tasks (project_id, agent_id, assigned_by, kind, instructions, status)
      VALUES (${project_id}, ${agent}, 'team_leader', ${kind}, ${instructions}, 'pending') RETURNING id`;
    await sendMessage(ctx.sql, {
      from: "team_leader", to: agent, kind: "assignment", projectId: project_id,
      body: `New ${kind} task ${t.id}: ${instructions}`,
    });
    await setProjectStatus(ctx.sql, project_id, "in_progress", ["pending", "assigned", "under_review"]);
    await logEvent(ctx.sql, { actor: "team_leader", type: "task_assigned", projectId: project_id, taskId: t.id, payload: { agent, kind } });
    return { task_id: t.id };
  },

  async list_project_tasks({ sql }, { project_id }) {
    return sql`
      SELECT id, agent_id, kind, status, attempts, parent_task_id, result_summary, created_at, finished_at
      FROM tasks WHERE project_id = ${project_id} AND kind <> 'inbox' ORDER BY created_at`;
  },

  async review_work(ctx, { task_id, verdict, feedback }) {
    const [t] = await ctx.sql`SELECT * FROM tasks WHERE id = ${task_id}`;
    if (!t) throw new ToolError("Task not found");
    if (t.status !== "under_review") throw new ToolError(`Task is ${t.status}, not waiting for review.`);
    await ctx.sql`UPDATE tasks SET status = 'completed', finished_at = coalesce(finished_at, now()) WHERE id = ${task_id}`;
    if (verdict === "accept") {
      await logEvent(ctx.sql, { actor: "team_leader", type: "work_accepted", projectId: t.project_id, taskId: task_id });
      await setProjectStatus(ctx.sql, t.project_id, "in_progress", ["under_review"]);
      return "accepted";
    }
    if (!feedback || feedback.trim().length < 10) throw new ToolError("Give specific feedback for a revision.");
    // Count earlier revisions in this chain.
    const [{ n }] = await ctx.sql`
      WITH RECURSIVE chain AS (
        SELECT id, parent_task_id FROM tasks WHERE id = ${task_id}
        UNION ALL SELECT t.id, t.parent_task_id FROM tasks t JOIN chain c ON t.id = c.parent_task_id
      ) SELECT count(*)::int - 1 AS n FROM chain`;
    if (n >= MAX_REVISIONS) {
      throw new ToolError(`Already revised ${n} times. Accept the work or report the problem to the CEO.`);
    }
    const [nt] = await ctx.sql`
      INSERT INTO tasks (project_id, agent_id, assigned_by, kind, instructions, status, parent_task_id)
      VALUES (${t.project_id}, ${t.agent_id}, 'team_leader', ${t.kind},
              ${`${t.instructions ?? ""}\n\nREVISION REQUESTED by the Team Leader:\n${feedback}`}, 'pending', ${task_id})
      RETURNING id`;
    await sendMessage(ctx.sql, {
      from: "team_leader", to: t.agent_id, kind: "correction_request", projectId: t.project_id,
      body: `Please revise (task ${nt.id}): ${feedback}`,
    });
    await setProjectStatus(ctx.sql, t.project_id, "in_progress", ["under_review"]);
    await logEvent(ctx.sql, { actor: "team_leader", type: "revision_requested", projectId: t.project_id, taskId: nt.id, payload: { agent: t.agent_id } });
    return { new_task_id: nt.id };
  },

  async report_to_ceo(ctx, { project_id, summary }) {
    await projectExists(ctx.sql, project_id);
    await sendMessage(ctx.sql, { from: "team_leader", to: "ceo", kind: "report", body: summary, projectId: project_id });
    await logEvent(ctx.sql, { actor: "team_leader", type: "reported_to_ceo", projectId: project_id, taskId: ctx.taskId });
    return "report sent to the CEO";
  },

  async list_photos({ sql }, { project_id }) {
    const rows = await sql`
      SELECT id, original_name, width, height, caption, uploaded_at FROM photos WHERE project_id = ${project_id} ORDER BY uploaded_at`;
    return rows.map((r) => ({
      id: r.id, file: r.original_name, caption: r.caption, width: r.width, height: r.height,
      orientation: r.width && r.height ? (r.width > r.height * 1.15 ? "landscape" : r.height > r.width * 1.15 ? "portrait" : "square") : "unknown",
      use_as: `photo:${r.id}`,
    }));
  },

  async view_photo({ sql }, { photo_id }) {
    const [p] = await sql`SELECT id, file_path, mime_type, original_name FROM photos WHERE id = ${photo_id}`;
    if (!p) throw new ToolError("Photo not found");
    const thumb = await photoThumbnail(p as unknown as PhotoRef);
    return new ImageResult(`Photo ${p.id} (${p.original_name ?? "upload"})`, [{ data: thumb.toString("base64"), mimeType: "image/jpeg", label: "photo" }]);
  },

  async submit_design_brief(ctx, { brief }) {
    const t = await currentWorkTask(ctx, "plan");
    const photos = await ctx.sql`SELECT id FROM photos WHERE project_id = ${t.project_id}`;
    const known = new Set(photos.map((p) => p.id));
    const unknown = (brief.sections as { photo_ids?: string[] }[]).flatMap((s) => s.photo_ids ?? []).filter((id) => !known.has(id));
    if (unknown.length) throw new ToolError(`Unknown photo ids: ${unknown.join(", ")}. Use list_photos.`);
    const pricing = await getPricing(ctx.sql);
    const badAddons = (brief.recommended_addons as { id: string }[]).filter((a) => !pricing.addons.some((p) => p.id === a.id));
    if (badAddons.length) throw new ToolError(`Unknown add-on ids: ${badAddons.map((a) => a.id).join(", ")}. Valid: ${pricing.addons.map((a) => a.id).join(", ")}`);
    return submitWork(ctx, t, "design_brief", JSON.stringify(brief, null, 2), {}, "Design brief");
  },

  async get_previous_design_html({ sql }, { project_id }) {
    const [d] = await sql`SELECT version, meta FROM deliverables WHERE project_id = ${project_id} AND kind = 'design_pdf' ORDER BY version DESC LIMIT 1`;
    if (!d) throw new ToolError("No design submitted yet for this project.");
    return `<!-- version ${d.version} -->\n` + (await readStored(d.meta.html)).toString("utf8");
  },

  async preview_design(ctx, { html }) {
    const t = await currentWorkTask(ctx, "design");
    const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM events WHERE task_id = ${t.id} AND type = 'design_previewed'`;
    if (n >= MAX_PREVIEWS_PER_TASK) throw new ToolError("Preview limit reached for this task. Submit your design.");
    const photos = await projectPhotos(ctx.sql, t.project_id);
    const r = await renderMockup(html, photos, "preview");
    await logEvent(ctx.sql, { actor: ctx.agentId, type: "design_previewed", projectId: t.project_id, taskId: t.id });
    return new ImageResult(
      `Preview rendered. Desktop height ${r.desktopHeight}px, mobile height ${r.mobileHeight}px.\n` +
        (r.warnings.length ? `WARNINGS:\n- ${r.warnings.join("\n- ")}` : "No technical warnings.") +
        `\nImages: ${r.desktopChunks.length} desktop part(s) from top to bottom, then ${r.mobileChunks.length} mobile part(s).`,
      [
        ...r.desktopChunks.map((b, i) => ({ data: b.toString("base64"), mimeType: "image/jpeg", label: `desktop ${i + 1}` })),
        ...r.mobileChunks.map((b, i) => ({ data: b.toString("base64"), mimeType: "image/jpeg", label: `mobile ${i + 1}` })),
      ],
    );
  },

  async submit_design(ctx, { html, notes }) {
    const t = await currentWorkTask(ctx, "design");
    const sql = ctx.sql;
    const photos = await projectPhotos(sql, t.project_id);
    const [final, preview] = [await renderMockup(html, photos, "final"), await renderMockup(html, photos, "preview")];
    if (!final.text.trim()) throw new ToolError("The design has no visible text. Check the HTML.");
    const [{ v }] = await sql`
      SELECT coalesce(max(version), 0)::int + 1 AS v FROM deliverables WHERE project_id = ${t.project_id} AND kind = 'design_pdf'`;
    const [biz] = await sql`SELECT b.name, b.city FROM businesses b JOIN projects p ON p.business_id = b.id WHERE p.id = ${t.project_id}`;
    const pdf = await buildProposalPdf({
      agency: await getBranding(sql), businessName: biz.name, city: biz.city, version: v,
      desktop: final.desktop, desktopHeight: final.desktopHeight, mobile: final.mobile, mobileHeight: final.mobileHeight,
      desktopBreaks: final.desktopBreaks,
    });
    const base = `projects/${t.project_id}/designs/v${v}`;
    await writeStored(`${base}/design.html`, html);
    await writeStored(`${base}/text.txt`, final.text);
    await writeStored(`${base}/desktop.jpg`, final.desktop);
    await writeStored(`${base}/mobile.jpg`, final.mobile);
    const chunkPaths: { desktop: string[]; mobile: string[] } = { desktop: [], mobile: [] };
    for (const [i, b] of preview.desktopChunks.entries()) chunkPaths.desktop.push(await writeStored(`${base}/preview-desktop-${i + 1}.jpg`, b));
    for (const [i, b] of preview.mobileChunks.entries()) chunkPaths.mobile.push(await writeStored(`${base}/preview-mobile-${i + 1}.jpg`, b));
    const pdfPath = await writeStored(`${base}/proposal.pdf`, pdf);
    const meta = {
      html: `${base}/design.html`, text: `${base}/text.txt`, desktop: `${base}/desktop.jpg`, mobile: `${base}/mobile.jpg`,
      chunks: chunkPaths, warnings: final.warnings, desktop_height: final.desktopHeight, mobile_height: final.mobileHeight,
      photos_used: photoIdsIn(html), pdf_bytes: pdf.length,
    };
    return submitWork(ctx, t, "design_pdf", notes, meta, "PDF design", pdfPath, v);
  },

  async submit_pitch_text(ctx, { text }) {
    const t = await currentWorkTask(ctx, "pitch");
    const words = text.trim().split(/\s+/).length;
    if (words < 80 || words > 260) throw new ToolError(`The pitch has ${words} words. Aim for 120-200.`);
    return submitWork(ctx, t, "pitch_text", text.trim(), { words }, "Pitch text");
  },

  async view_design({ sql }, { project_id, version }) {
    const [d] = await sql`
      SELECT version, content, meta FROM deliverables WHERE project_id = ${project_id} AND kind = 'design_pdf'
        AND ${version ? sql`version = ${version}` : sql`true`} ORDER BY version DESC LIMIT 1`;
    if (!d) throw new ToolError("No design submitted yet.");
    const text = (await readStored(d.meta.text)).toString("utf8");
    const images = [];
    for (const [i, p] of (d.meta.chunks?.desktop ?? []).entries()) images.push({ data: (await readStored(p)).toString("base64"), mimeType: "image/jpeg", label: `desktop ${i + 1}` });
    for (const [i, p] of (d.meta.chunks?.mobile ?? []).entries()) images.push({ data: (await readStored(p)).toString("base64"), mimeType: "image/jpeg", label: `mobile ${i + 1}` });
    return new ImageResult(
      `Design version ${d.version}. Designer notes: ${d.content}\n` +
        (d.meta.warnings?.length ? `Render warnings: ${d.meta.warnings.join("; ")}\n` : "") +
        `Images: desktop parts top to bottom, then mobile parts.\n\nALL VISIBLE TEXT ON THE PAGE:\n${text}`,
      images,
    );
  },

  async submit_review(ctx, a) {
    const t = await currentWorkTask(ctx, "review");
    const [vers] = await ctx.sql`
      SELECT (SELECT max(version) FROM deliverables WHERE project_id = ${t.project_id} AND kind = 'design_pdf') AS design_v,
             (SELECT max(version) FROM deliverables WHERE project_id = ${t.project_id} AND kind = 'pitch_text') AS pitch_v`;
    const lines = [
      `Design (v${vers.design_v ?? "–"}): ${a.design_verdict === "approve" ? "APPROVED" : "CHANGES NEEDED"}`,
      ...(a.design_issues as string[]).map((i) => `  - ${i}`),
      `Pitch text (v${vers.pitch_v ?? "–"}): ${a.pitch_verdict === "approve" ? "APPROVED" : a.pitch_verdict === "not_reviewed" ? "not reviewed" : "CHANGES NEEDED"}`,
      ...(a.pitch_issues as string[]).map((i) => `  - ${i}`),
      "", `Summary: ${a.summary}`,
    ];
    return submitWork(ctx, t, "editor_review", lines.join("\n"),
      { design_verdict: a.design_verdict, pitch_verdict: a.pitch_verdict, design_version: vers.design_v, pitch_version: vers.pitch_v },
      `Review (design: ${a.design_verdict}, pitch: ${a.pitch_verdict})`);
  },

  async submit_pricing_note(ctx, { project_id, addons, notes }) {
    await projectExists(ctx.sql, project_id);
    const pricing = await getPricing(ctx.sql);
    const unknown = (addons as { id: string }[]).filter((a) => !pricing.addons.some((p) => p.id === a.id));
    if (unknown.length) throw new ToolError(`Unknown add-on ids: ${unknown.map((a) => a.id).join(", ")}. Valid: ${pricing.addons.map((a) => `${a.id} (${a.name})`).join(", ")}`);
    const sel = addons as { id: string; qty?: number; reason: string }[];
    const range = oneTimeRange(pricing, sel);
    const fmt = (min: number, max: number) => (min === max ? formatEur(min) : `${formatEur(min)} – ${formatEur(max)}`);
    const lines = [`Basic website: ${formatEur(pricing.basePrice)}`];
    const monthly: string[] = [];
    for (const s of sel) {
      const a = pricing.addons.find((p) => p.id === s.id)!;
      const qty = a.unit === "each" ? s.qty ?? 1 : 1;
      const price = fmt(a.price * qty, (a.priceMax ?? a.price) * qty);
      (a.unit === "per month" ? monthly : lines).push(`+ ${a.name}${qty > 1 ? ` ×${qty}` : ""}: ${price}${a.unit === "per month" ? " / month" : ""} (${s.reason})`);
    }
    const content = [
      "INTERNAL: for the owner only. Never shown to the business.", "",
      ...lines, "",
      `One-time total: ${fmt(range.min, range.max)}`,
      range.grossMin !== null ? `Incl. ${pricing.vatRate}% VAT: ${fmt(range.grossMin, range.grossMax!)}` : "",
      monthly.length ? `\nOptional monthly:\n${monthly.join("\n")}` : "",
      `\n${vatExplanation(pricing)}`,
      notes ? `\nTeam Leader notes: ${notes}` : "",
      "This is a starting point for discussion. The final price is agreed with the customer.",
    ].filter((l) => l !== "").join("\n");
    const [{ v }] = await ctx.sql`
      SELECT coalesce(max(version), 0)::int + 1 AS v FROM deliverables WHERE project_id = ${project_id} AND kind = 'pricing_note'`;
    await ctx.sql`
      INSERT INTO deliverables (project_id, kind, version, content, created_by, meta)
      VALUES (${project_id}, 'pricing_note', ${v}, ${content}, 'team_leader', ${ctx.sql.json({ addons: sel, range } as never)})`;
    await logEvent(ctx.sql, { actor: "team_leader", type: "deliverable_submitted", projectId: project_id, taskId: ctx.taskId, payload: { kind: "pricing_note", version: v } });
    return content;
  },

  async present_for_approval(ctx, { project_id, summary }) {
    const sql = ctx.sql;
    await projectExists(sql, project_id);
    const latest = await sql`
      SELECT DISTINCT ON (kind) id, kind, version FROM deliverables
      WHERE project_id = ${project_id} AND kind IN ('design_pdf', 'pitch_text') ORDER BY kind, version DESC`;
    const byKind = new Map(latest.map((d) => [d.kind as string, d]));
    if (!byKind.has("design_pdf") || !byKind.has("pitch_text")) throw new ToolError("Both a design PDF and a pitch text are needed.");
    const open = await sql`SELECT kind FROM tasks WHERE project_id = ${project_id} AND kind <> 'inbox'
      AND status IN ('pending', 'assigned', 'in_progress', 'under_review')`;
    if (open.length) throw new ToolError(`The team is still working (open: ${open.map((o) => o.kind).join(", ")}). Wait for the Team Leader's report.`);
    const [pricing] = await sql`SELECT 1 FROM deliverables WHERE project_id = ${project_id} AND kind = 'pricing_note' LIMIT 1`;
    if (!pricing) throw new ToolError("The Team Leader has not written the pricing note yet.");
    const states = await sql`
      SELECT DISTINCT ON (gate) gate, decision, deliverable_version FROM approval_decisions
      WHERE project_id = ${project_id} ORDER BY gate, id DESC`;
    const presented: string[] = [];
    for (const kind of ["design_pdf", "pitch_text"] as const) {
      const d = byKind.get(kind)!;
      const st = states.find((s) => s.gate === kind);
      if (st?.decision === "approved" && st.deliverable_version === d.version) continue; // already approved
      try {
        await requestApproval(sql, { projectId: project_id, gate: kind, deliverableId: d.id, requestedBy: "ceo", summary });
        presented.push(`${kind} v${d.version}`);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
    }
    if (!presented.length) return "Everything is already approved by the owner.";
    return `Presented to the owner: ${presented.join(", ")}.`;
  },

  async request_lead_search(ctx, { what, where, how_many, notes }) {
    const body = `Search request from the owner: find about ${how_many} ${what} in ${where} that have no website.` +
      (notes ? ` Notes: ${notes}` : "") + " Assign a search task to the Searcher.";
    await sendMessage(ctx.sql, { from: "ceo", to: "team_leader", kind: "assignment", body });
    await logEvent(ctx.sql, { actor: "ceo", type: "delegated", taskId: ctx.taskId, payload: { to: "team_leader", search: true } });
    return "search request sent to the Team Leader";
  },

  async start_maps_search(ctx, { keyword, city, max_results }) {
    const t = await currentWorkTask(ctx, "search");
    const [{ today }] = await ctx.sql`SELECT count(*)::int AS today FROM lead_searches WHERE created_at > now() - interval '24 hours'`;
    if (today >= MAX_SEARCHES_PER_DAY()) {
      throw new ToolError(`Daily search limit reached (${MAX_SEARCHES_PER_DAY()} searches per 24 hours) to protect the owner's internet connection from being blocked by Google. Report what you have.`);
    }
    const [{ mine }] = await ctx.sql`SELECT count(*)::int AS mine FROM lead_searches WHERE task_id = ${t.id}`;
    if (mine >= 3) throw new ToolError("At most 3 searches per task. Submit your report.");
    const max = Math.min(max_results, MAX_RESULTS_PER_SEARCH());
    try {
      const place = await findCity(city);
      const depth = Math.max(1, Math.ceil(max / 20));
      // Small towns may be missing from the scraper's town list: then let Google place "keyword in town".
      const jobId = place
        ? await createSearchJob({ keyword, lat: place.lat, lon: place.lon, depth, name: `${keyword} ${city}` })
        : await createSearchJob({ keyword: `${keyword} in ${city}`, depth, name: `${keyword} ${city}` });
      const [s] = await ctx.sql`
        INSERT INTO lead_searches (task_id, keyword, city, max_results, engine_job_id)
        VALUES (${t.id}, ${keyword}, ${place?.label ?? city}, ${max}, ${jobId}) RETURNING id`;
      await logEvent(ctx.sql, { actor: ctx.agentId, type: "progress", taskId: t.id, payload: { note: `Searching Google Maps: ${keyword} in ${place?.label ?? city}` } });
      return { search_id: s.id, searching: `${keyword} near ${place?.label ?? city}`, max_results: max, note: "Now call check_maps_search with this search_id." };
    } catch (e) {
      if (e instanceof ScraperError) throw new ToolError(e.message);
      throw e;
    }
  },

  async check_maps_search(ctx, { search_id }) {
    const t = await currentWorkTask(ctx, "search");
    const [s] = await ctx.sql`SELECT * FROM lead_searches WHERE id = ${search_id} AND task_id = ${t.id}`;
    if (!s) throw new ToolError("Unknown search_id for your task.");
    if (s.status !== "running") return { status: s.status, found: s.found, new_leads: s.kept, error: s.error };
    try {
      let st = await jobStatus(s.engine_job_id);
      const until = Date.now() + 45_000;
      while ((st.status === "pending" || st.status === "working") && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 5000));
        st = await jobStatus(s.engine_job_id);
      }
      if (st.status === "pending" || st.status === "working") {
        return { status: "still running", places_so_far: st.places, percent: st.percent, note: "Call check_maps_search again." };
      }
      if (st.status === "failed") {
        await ctx.sql`UPDATE lead_searches SET status = 'failed', error = ${st.error}, finished_at = now() WHERE id = ${s.id}`;
        return { status: "failed", error: st.error ?? "unknown error (Google may be limiting requests from this connection)" };
      }
      const rows = await jobRows(s.engine_job_id);
      const candidates = rows.map(rowToCandidate).filter((c): c is NonNullable<typeof c> => c !== null);
      const saved: { name: string; category: string | null; city: string | null; rating: number | null; website: string }[] = [];
      for (const c of candidates) {
        const [dup] = await ctx.sql`SELECT 1 FROM businesses WHERE dedupe_key = ${c.dedupeKey} UNION ALL SELECT 1 FROM leads WHERE dedupe_key = ${c.dedupeKey} LIMIT 1`;
        if (dup) continue;
        await ctx.sql`
          INSERT INTO leads (search_id, name, category, address, postal_code, city, phone, maps_url, rating, review_count,
                             website, website_kind, opening_hours, place_id, dedupe_key)
          VALUES (${s.id}, ${c.name}, ${c.category}, ${c.address}, ${c.postalCode}, ${c.city}, ${c.phone}, ${c.mapsUrl},
                  ${c.rating}, ${c.reviewCount}, ${c.website}, ${c.websiteKind}, ${c.openingHours}, ${c.placeId}, ${c.dedupeKey})
          ON CONFLICT (dedupe_key) DO NOTHING`;
        saved.push({ name: c.name, category: c.category, city: c.city, rating: c.rating, website: c.websiteKind === "none" ? "none" : "social page only" });
      }
      await ctx.sql`UPDATE lead_searches SET status = 'done', found = ${rows.length}, kept = ${saved.length}, finished_at = now() WHERE id = ${s.id}`;
      await logEvent(ctx.sql, { actor: ctx.agentId, type: "leads_found", taskId: t.id, payload: { count: saved.length, search: `${s.keyword} ${s.city}` } });
      return {
        status: "done", places_found: rows.length, without_website: candidates.length,
        new_leads_saved: saved.length, skipped_already_known: candidates.length - saved.length, leads: saved.slice(0, 60),
      };
    } catch (e) {
      if (e instanceof ScraperError) throw new ToolError(e.message);
      throw e;
    }
  },

  async submit_search_report(ctx, { summary }) {
    const t = await currentWorkTask(ctx, "search");
    const [{ n }] = await ctx.sql`
      SELECT coalesce(sum(kept), 0)::int AS n FROM lead_searches WHERE task_id = ${t.id} AND status = 'done'`;
    const result = `Search finished: ${n} new lead(s) on the Leads page.`;
    await ctx.sql`UPDATE tasks SET status = 'under_review', result_summary = ${`${result} ${summary}`.slice(0, 1000)}, finished_at = now() WHERE id = ${t.id}`;
    await sendMessage(ctx.sql, { from: ctx.agentId, to: "team_leader", kind: "report", body: `${result} ${summary} Task ${t.id} is ready for your review.` });
    await logEvent(ctx.sql, { actor: ctx.agentId, type: "deliverable_submitted", taskId: t.id, payload: { kind: "search_report", version: 1 } });
    return result;
  },

  async submit_research_report(ctx, { report, website_status, website_url, sources }) {
    const t = await currentTask(ctx);
    if (t.kind !== "research") throw new ToolError("Your current task is not a research task.");
    if (t.status !== "in_progress") throw new ToolError("This task was already submitted.");
    if ((website_status === "has_website" || website_status === "broken") && !website_url) {
      throw new ToolError("Give the website_url you checked.");
    }
    return ctx.sql.begin(async (tx) => {
      const [{ v }] = await tx`
        SELECT coalesce(max(version), 0)::int + 1 AS v FROM deliverables
        WHERE project_id = ${t.project_id} AND kind = 'research_report'`;
      const content = `${report.trim()}\n\nSources:\n${(sources as string[]).map((s) => `- ${s}`).join("\n")}`;
      await tx`
        INSERT INTO deliverables (project_id, kind, version, content, created_by)
        VALUES (${t.project_id}, 'research_report', ${v}, ${content}, 'researcher')`;
      const ws = website_status === "unclear" ? "unverified" : website_status;
      await tx`
        UPDATE businesses SET website_status = ${ws}, website_url = ${website_url ?? null},
          research_notes = ${`Research report v${v} (${new Date().toISOString().slice(0, 10)}): website ${website_status}`},
          updated_at = now()
        WHERE id = (SELECT business_id FROM projects WHERE id = ${t.project_id})`;
      const summary = `Research report v${v} submitted. Website: ${website_status}${website_url ? ` (${website_url})` : ""}.`;
      await tx`UPDATE tasks SET status = 'under_review', result_summary = ${summary}, finished_at = now() WHERE id = ${t.id}`;
      await tx`UPDATE projects SET status = 'under_review', updated_at = now()
               WHERE id = ${t.project_id} AND status IN ('in_progress', 'assigned')`;
      await sendMessage(tx, {
        from: "researcher", to: "team_leader", kind: "report", projectId: t.project_id,
        body: `${summary} Task ${t.id} is ready for your review.`,
      });
      await logEvent(tx, { actor: "researcher", type: "deliverable_submitted", projectId: t.project_id, taskId: t.id, payload: { kind: "research_report", version: v } });
      return summary;
    });
  },
};

// ---------------------------------------------------------------------------
// Helpers for specialist submissions
// ---------------------------------------------------------------------------
async function currentWorkTask(ctx: ToolContext, kind: string) {
  const t = await currentTask(ctx);
  if (t.kind !== kind) throw new ToolError(`Your current task is a ${t.kind} task, not ${kind}.`);
  if (t.status !== "in_progress") throw new ToolError("This task was already submitted.");
  return t;
}

async function projectPhotos(sql: Sql, projectId: string): Promise<PhotoRef[]> {
  return (await sql`SELECT id, file_path, mime_type FROM photos WHERE project_id = ${projectId}`) as unknown as PhotoRef[];
}

/** Stores a deliverable, marks the task as submitted and tells the Team Leader. */
async function submitWork(
  ctx: ToolContext, t: Record<string, any>, kind: string, content: string, meta: Record<string, unknown>,
  label: string, filePath: string | null = null, fixedVersion?: number,
) {
  return ctx.sql.begin(async (tx) => {
    const [{ v }] = fixedVersion ? [{ v: fixedVersion }] : await tx`
      SELECT coalesce(max(version), 0)::int + 1 AS v FROM deliverables WHERE project_id = ${t.project_id} AND kind = ${kind}`;
    await tx`
      INSERT INTO deliverables (project_id, kind, version, content, file_path, created_by, meta)
      VALUES (${t.project_id}, ${kind}, ${v}, ${content}, ${filePath}, ${ctx.agentId}, ${tx.json(meta as never)})`;
    const summary = `${label} v${v} submitted.`;
    await tx`UPDATE tasks SET status = 'under_review', result_summary = ${summary}, finished_at = now() WHERE id = ${t.id}`;
    await tx`UPDATE projects SET status = 'under_review', updated_at = now()
             WHERE id = ${t.project_id} AND status IN ('in_progress', 'assigned')`;
    await sendMessage(tx, {
      from: ctx.agentId, to: "team_leader", kind: "report", projectId: t.project_id,
      body: `${summary} Task ${t.id} is ready for your review.`,
    });
    await logEvent(tx, { actor: ctx.agentId, type: "deliverable_submitted", projectId: t.project_id, taskId: t.id, payload: { kind, version: v } });
    return summary;
  });
}
