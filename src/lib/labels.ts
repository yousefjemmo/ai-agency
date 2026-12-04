export const PROJECT_STATUSES = [
  "pending", "assigned", "in_progress", "under_review",
  "completed", "awaiting_owner_approval", "approved", "rejected",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  pending: "New",
  assigned: "Handed over",
  in_progress: "In progress",
  under_review: "Being checked",
  completed: "Completed",
  awaiting_owner_approval: "Waiting for you",
  approved: "Approved",
  rejected: "Rejected",
};

export const AGENT_STATUS_LABELS: Record<string, string> = {
  offline: "Offline",
  idle: "Idle",
  working: "Working",
  waiting_capacity: "Waiting for capacity",
  in_meeting: "In a meeting",
  error: "Error",
  not_hired: "Not hired yet",
};

export const DELIVERABLE_LABELS: Record<string, string> = {
  research_report: "Research report",
  design_brief: "Design brief",
  design_pdf: "PDF design preview",
  pitch_text: "Pitch text",
  pricing_note: "Pricing note (internal)",
  editor_review: "Editor review",
};

export const ACTOR_NAMES: Record<string, string> = {
  owner: "You",
  system: "System",
  ceo: "CEO",
  team_leader: "Team Leader",
  searcher: "Searcher",
  researcher: "Researcher",
  planner: "Planner",
  web_designer: "Web Designer",
  copywriter: "Copywriter",
  editor: "Editor / QA",
};

export const EVENT_LABELS: Record<string, string> = {
  business_posted: "posted a new business",
  business_updated: "updated business details",
  approval_requested: "asked for your approval",
  approval_decided: "recorded a decision",
  opportunity_rejected: "rejected a business",
  gate_authorized: "authorized a next step",
  deal_updated: "updated the deal status",
  settings_updated: "updated settings",
  demo_seeded: "loaded demo data",
  engine_started: "started the agent engine",
  delegated: "handed the project to the Team Leader",
  task_assigned: "assigned a task",
  task_started: "started working",
  task_completed: "finished a task",
  task_failed: "could not complete a task",
  task_retry: "will retry a task",
  waiting_for_capacity: "is waiting for Claude usage capacity",
  tool_denied: "tried a tool it is not allowed to use (blocked)",
  progress: "noted progress",
  message_sent: "sent a message",
  deliverable_submitted: "submitted work",
  work_accepted: "accepted the work",
  revision_requested: "asked for a revision",
  reported_to_ceo: "reported to the CEO",
  photos_uploaded: "uploaded photos",
  design_previewed: "checked a design preview",
  task_retried: "asked to retry a failed task",
  leads_found: "found new leads",
  lead_started: "started a project from a lead",
  lead_dismissed: "dismissed a lead",
  business_erased: "permanently deleted a business's data",
  password_changed: "changed the password",
  two_factor_enabled: "turned on two-factor login",
  two_factor_disabled: "turned off two-factor login",
  recovery_code_used: "logged in with a recovery code",
};

const ACTIVITY_VERBS: Record<string, string> = {
  searching: "searched the web",
  reading: "read",
  talking: "talked",
  writing: "wrote",
  designing: "designed and checked",
  working: "used a tool",
};

const TOOL_LABELS: Record<string, string> = {
  WebSearch: "web search",
  WebFetch: "web page",
  get_project: "project data",
  list_projects: "project list",
  get_deliverable: "a deliverable",
  list_project_tasks: "task list",
  send_message: "message",
  reply_to_owner: "reply to you",
  delegate_to_team_leader: "assignment to the Team Leader",
  assign_task: "task assignment",
  review_work: "work review",
  report_to_ceo: "report to the CEO",
  submit_research_report: "research report",
  list_photos: "photo list",
  view_photo: "a photo",
  submit_design_brief: "design brief",
  get_previous_design_html: "the previous design",
  preview_design: "design preview",
  submit_design: "final design (PDF)",
  submit_pitch_text: "pitch text",
  view_design: "the design",
  submit_review: "quality review",
  submit_pricing_note: "pricing note",
  present_for_approval: "presentation to you",
  request_lead_search: "search request to the Team Leader",
  start_maps_search: "Google Maps search",
  check_maps_search: "search results",
  submit_search_report: "search report",
  log_progress: "progress note",
};

/** Human-readable text for an activity event. */
export function describeEvent(e: { type: string; payload: Record<string, any> | null }): string {
  const p = e.payload ?? {};
  if (e.type === "tool_call") {
    const what = TOOL_LABELS[p.tool] ?? p.tool;
    const verb = ACTIVITY_VERBS[p.activity] ?? "used";
    return `${verb}: ${what}${p.detail ? ` (${p.detail})` : ""}`;
  }
  if (e.type === "progress") return `noted: ${p.note}`;
  if (e.type === "task_assigned") return `assigned a ${p.kind} task to ${ACTOR_NAMES[p.agent] ?? p.agent}`;
  if (e.type === "task_started") return `started a${p.kind === "inbox" ? "n inbox" : ` ${p.kind}`} task${p.attempt > 1 ? ` (attempt ${p.attempt})` : ""}`;
  if (e.type === "task_failed" || e.type === "task_retry") return `${EVENT_LABELS[e.type]}: ${p.reason ?? ""}`;
  if (e.type === "message_sent" && p.to) return `sent a message to ${ACTOR_NAMES[p.to] ?? p.to}`;
  if (e.type === "deliverable_submitted") return `submitted ${p.kind?.replace("_", " ")} v${p.version}`;
  return EVENT_LABELS[e.type] ?? e.type.replaceAll("_", " ");
}

export function timeAgo(d: Date | string): string {
  const t = typeof d === "string" ? new Date(d) : d;
  const s = Math.round((Date.now() - t.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
