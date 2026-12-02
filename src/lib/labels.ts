export const PROJECT_STATUSES = [
  "pending", "assigned", "in_progress", "under_review",
  "completed", "awaiting_owner_approval", "approved", "rejected",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  pending: "Pending",
  assigned: "Assigned",
  in_progress: "In Progress",
  under_review: "Under Review",
  completed: "Completed",
  awaiting_owner_approval: "Awaiting Your Approval",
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
};

export const DELIVERABLE_LABELS: Record<string, string> = {
  research_report: "Research report",
  design_brief: "Design brief",
  design_pdf: "PDF design preview",
  pitch_text: "Pitch text",
  pricing_note: "Pricing note (internal)",
};

export const ACTOR_NAMES: Record<string, string> = {
  owner: "You",
  system: "System",
  ceo: "CEO",
  team_leader: "Team Leader",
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
};

export function timeAgo(d: Date | string): string {
  const t = typeof d === "string" ? new Date(d) : d;
  const s = Math.round((Date.now() - t.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
