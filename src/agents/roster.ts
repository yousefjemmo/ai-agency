// Which tools each agent may use. This list is enforced twice:
//  1. Claude Code only gets these tools (--tools / --allowedTools / dontAsk mode).
//  2. The agency tool server refuses any tool that is not on the caller's list.

export type AgentId = "ceo" | "team_leader" | "researcher" | "planner" | "web_designer" | "copywriter" | "editor";

/** Claude Code built-in tools an agent may use. Everything else (shell, files…) is off. */
export const BUILTIN_TOOLS: Record<AgentId, string[]> = {
  ceo: [],
  team_leader: [],
  researcher: ["WebSearch", "WebFetch"],
  planner: [],
  web_designer: [],
  copywriter: [],
  editor: [],
};

/** Agency tools (served by src/agents/mcp-server.ts) each agent may call. */
export const AGENCY_TOOLS: Record<AgentId, string[]> = {
  ceo: [
    "get_project", "list_projects", "get_deliverable", "send_message", "log_progress",
    "reply_to_owner", "delegate_to_team_leader", "view_design", "present_for_approval",
  ],
  team_leader: [
    "get_project", "list_projects", "get_deliverable", "send_message", "log_progress",
    "assign_task", "list_project_tasks", "review_work", "report_to_ceo", "view_design", "submit_pricing_note",
  ],
  researcher: ["get_project", "send_message", "log_progress", "submit_research_report"],
  planner: [
    "get_project", "get_deliverable", "send_message", "log_progress", "list_photos", "view_photo", "submit_design_brief",
  ],
  web_designer: [
    "get_project", "get_deliverable", "send_message", "log_progress", "list_photos", "view_photo",
    "get_previous_design_html", "preview_design", "submit_design",
  ],
  copywriter: ["get_project", "get_deliverable", "send_message", "log_progress", "submit_pitch_text"],
  editor: ["get_project", "get_deliverable", "send_message", "log_progress", "view_design", "submit_review"],
};

/** Task kinds the Team Leader may assign to each specialist. */
export const ASSIGNABLE_KINDS: Partial<Record<AgentId, string[]>> = {
  researcher: ["research"],
  planner: ["plan"],
  web_designer: ["design"],
  copywriter: ["pitch"],
  editor: ["review"],
};

export function isAgentId(x: string): x is AgentId {
  return x in BUILTIN_TOOLS;
}
