import { describe, expect, it } from "vitest";
import { deriveAgent, visitTargetFor } from "@/lib/office-state";

const base = {
  id: "researcher", name: "Researcher", role: "r", shown_status: "working",
  task_kind: "research", task_project_title: "Café X", current_task_id: "t1",
};
const now = Date.parse("2026-12-02T12:00:00Z");
const ev = (payload: Record<string, unknown>, secondsAgo: number, id = 1) => ({
  id, actor: "researcher", payload, task_id: "t1", created_at: new Date(now - secondsAgo * 1000),
});

describe("virtual office: animation comes only from real records", () => {
  it("shows a web search while the researcher is searching", () => {
    const a = deriveAgent(base, ev({ tool: "WebSearch", activity: "searching", detail: "Café X Essen" }, 3), null, now);
    expect(a).toMatchObject({ pose: "working", activity: "searching" });
    expect(a.bubble).toContain("Café X Essen");
  });

  it("shows 'thinking' when the agent is running but has not used a tool recently", () => {
    const a = deriveAgent(base, null, null, now);
    expect(a).toMatchObject({ pose: "working", activity: "thinking" });
  });

  it("does not animate anyone when the engine is off", () => {
    const a = deriveAgent({ ...base, shown_status: "offline" },
      ev({ tool: "WebSearch", activity: "searching" }, 2),
      ev({ tool: "submit_research_report", activity: "writing" }, 2), now);
    expect(a).toMatchObject({ pose: "offline", activity: null, bubble: null, visit: null });
  });

  it("walks to the Team Leader after handing in work, only shortly after it happened", () => {
    const submit = ev({ tool: "submit_research_report", activity: "writing" }, 4, 42);
    expect(deriveAgent({ ...base, shown_status: "idle" }, null, submit, now).visit)
      .toMatchObject({ eventId: 42, target: "team_leader", label: "Handing in work to the Team Leader" });
    const old = ev({ tool: "submit_research_report", activity: "writing" }, 60, 43);
    expect(deriveAgent({ ...base, shown_status: "idle" }, null, old, now).visit).toBeNull();
  });

  it("maps hand-overs to the right colleague or room", () => {
    expect(visitTargetFor({ actor: "team_leader", payload: { tool: "assign_task", detail: "to web_designer" } })).toBe("web_designer");
    expect(visitTargetFor({ actor: "ceo", payload: { tool: "delegate_to_team_leader" } })).toBe("team_leader");
    expect(visitTargetFor({ actor: "ceo", payload: { tool: "present_for_approval" } })).toBe("presentation");
    expect(visitTargetFor({ actor: "team_leader", payload: { tool: "submit_pricing_note" } })).toBeNull();
    expect(visitTargetFor({ actor: "ceo", payload: { tool: "reply_to_owner" } })).toBeNull();
    expect(visitTargetFor({ actor: "researcher", payload: { tool: "WebSearch" } })).toBeNull();
  });

  it("shows waiting and error states honestly", () => {
    expect(deriveAgent({ ...base, shown_status: "waiting_capacity" }, null, null, now).pose).toBe("waiting");
    expect(deriveAgent({ ...base, shown_status: "error" }, null, null, now).pose).toBe("error");
  });
});
