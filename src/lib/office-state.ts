// Turns real agent data (status, current task, recorded tool calls) into what
// each character in the virtual office should be doing. Nothing here is
// invented: every pose and walk comes from a database record.
import type { Sql } from "./db";
import { agentsWithStatus } from "./engine-status";
import { describeEvent } from "./labels";

export type Pose = "offline" | "idle" | "working" | "waiting" | "error";
export type Activity = "searching" | "reading" | "writing" | "designing" | "talking" | "working" | "thinking";
/** Where a character walks to: another agent's desk, or a room. */
export type VisitTarget = string; // agent id | "presentation" | "meeting"

export type OfficeAgent = {
  id: string;
  name: string;
  role: string;
  status: string;
  pose: Pose;
  activity: Activity | null;
  bubble: string | null;
  taskKind: string | null;
  projectTitle: string | null;
  /** A recent hand-over / conversation: walk there once per event id. */
  visit: { eventId: number; target: VisitTarget; label: string } | null;
};

export type OfficeState = {
  engineOnline: boolean;
  agents: OfficeAgent[];
  feed: { id: number; actor: string; text: string; at: string }[];
  serverTime: string;
};

const VISIT_WINDOW_MS = 15_000;
const ACTIVITY_WINDOW_MS = 120_000;

type ToolEvent = { id: number; actor: string; payload: Record<string, any>; created_at: Date; task_id: string | null };

/** Which tool calls mean "go and talk to someone", and to whom. */
export function visitTargetFor(e: Pick<ToolEvent, "actor" | "payload">): VisitTarget | null {
  const tool = String(e.payload?.tool ?? "");
  const to = typeof e.payload?.detail === "string" ? e.payload.detail.match(/^to (\w+)$/)?.[1] : undefined;
  switch (tool) {
    case "delegate_to_team_leader": return "team_leader";
    case "report_to_ceo": return "ceo";
    case "assign_task": return to ?? null;
    case "send_message": return to ?? null;
    // Presenting finished work happens in the presentation room; ordinary replies are written at the desk.
    case "present_for_approval": return "presentation";
    default:
      // Specialists hand their finished work to the Team Leader.
      if (tool.startsWith("submit_") && tool !== "submit_pricing_note") return "team_leader";
      return null;
  }
}

/** A short sentence for a hand-over, e.g. "Assigning a task to Web Designer". */
export function visitLabel(tool: string, target: VisitTarget, names: Record<string, string>): string {
  const who = names[target] ?? target;
  switch (tool) {
    case "assign_task": return `Assigning a task to ${who}`;
    case "delegate_to_team_leader": return "Handing the project to the Team Leader";
    case "report_to_ceo": return "Reporting to the CEO";
    case "reply_to_owner": return "Writing to you";
    case "present_for_approval": return "Presenting work for your approval";
    case "send_message": return `Talking to ${who}`;
    default: return tool.startsWith("submit_") ? "Handing in work to the Team Leader" : `Talking to ${who}`;
  }
}

const ACTIVITY_TEXT: Record<Activity, string> = {
  searching: "Searching the web",
  reading: "Reading",
  writing: "Writing",
  designing: "Designing",
  talking: "Talking",
  working: "Working",
  thinking: "Thinking",
};

export function deriveAgent(
  a: { id: string; name: string; role: string; shown_status: string; task_kind: string | null; task_project_title: string | null; current_task_id: string | null },
  lastToolForTask: ToolEvent | null,
  lastVisitEvent: ToolEvent | null,
  now: number,
  names: Record<string, string> = {},
): OfficeAgent {
  const status = a.shown_status;
  const pose: Pose =
    status === "working" ? "working" :
    status === "waiting_capacity" ? "waiting" :
    status === "error" ? "error" :
    status === "idle" || status === "in_meeting" ? "idle" : "offline";

  let activity: Activity | null = null;
  let bubble: string | null = null;
  if (pose === "working") {
    const fresh = lastToolForTask && now - new Date(lastToolForTask.created_at).getTime() < ACTIVITY_WINDOW_MS;
    activity = fresh ? ((lastToolForTask!.payload.activity as Activity) ?? "working") : "thinking";
    const what = a.task_kind === "inbox" ? "Reading messages" : a.task_kind ? `Task: ${a.task_kind}` : "";
    bubble = fresh ? describeEvent({ type: "tool_call", payload: lastToolForTask!.payload }) : `${ACTIVITY_TEXT.thinking}${what ? ` · ${what}` : ""}`;
    bubble = bubble.charAt(0).toUpperCase() + bubble.slice(1);
  } else if (pose === "waiting") {
    bubble = "Waiting for Claude usage capacity";
  } else if (pose === "error") {
    bubble = "A task failed: see Team & Logs";
  }

  let visit: OfficeAgent["visit"] = null;
  if (lastVisitEvent && pose !== "offline" && now - new Date(lastVisitEvent.created_at).getTime() < VISIT_WINDOW_MS) {
    const target = visitTargetFor(lastVisitEvent);
    if (target && target !== a.id) {
      visit = { eventId: Number(lastVisitEvent.id), target, label: visitLabel(String(lastVisitEvent.payload.tool), target, names) };
    }
  }

  return {
    id: a.id, name: a.name, role: a.role, status, pose, activity, bubble,
    taskKind: a.task_kind, projectTitle: a.task_project_title, visit,
  };
}

export async function officeState(sql: Sql): Promise<OfficeState> {
  const [{ engine, agents }, toolEvents, feed] = await Promise.all([
    agentsWithStatus(sql),
    sql`SELECT id, actor, payload, created_at, task_id FROM events
        WHERE type = 'tool_call' AND created_at > now() - interval '3 minutes' ORDER BY id DESC LIMIT 300`,
    sql`SELECT e.id, e.actor, e.type, e.payload, e.created_at FROM events e
        WHERE e.actor <> 'owner' ORDER BY e.id DESC LIMIT 12`,
  ]);
  const now = Date.now();
  const events = toolEvents as unknown as ToolEvent[];
  const names = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  return {
    engineOnline: engine.online,
    serverTime: new Date(now).toISOString(),
    agents: agents.map((a) => {
      const lastTool = events.find((e) => e.actor === a.id && a.current_task_id && e.task_id === a.current_task_id) ?? null;
      const lastVisit = events.find((e) => e.actor === a.id && visitTargetFor(e) !== null) ?? null;
      return deriveAgent(a, lastTool, lastVisit, now, names);
    }),
    feed: feed.map((e) => ({
      id: Number(e.id), actor: e.actor as string,
      text: describeEvent({ type: e.type as string, payload: e.payload as Record<string, any> }),
      at: new Date(e.created_at).toISOString(),
    })),
  };
}
