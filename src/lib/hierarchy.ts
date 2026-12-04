// Who may talk to whom. The owner talks only to the CEO; the CEO talks to the
// owner and the Team Leader; the Team Leader manages all specialists.
// Specialists may also hand work to each other along the production line,
// but never to the owner or the CEO.
export const SPECIALISTS = ["searcher", "researcher", "planner", "web_designer", "copywriter", "editor"] as const;
export type Specialist = (typeof SPECIALISTS)[number];
export type Party = "owner" | "ceo" | "team_leader" | Specialist | "system";

const PEER_LINKS: Record<string, string[]> = {
  researcher: ["planner"],
  planner: ["web_designer", "copywriter"],
  web_designer: ["editor"],
  copywriter: ["editor"],
  editor: ["web_designer", "copywriter"],
};

export function canMessage(from: Party, to: Party): boolean {
  if (from === to) return false;
  if (from === "system") return to === "owner" || to === "ceo" || to === "team_leader";
  if (from === "owner") return to === "ceo";
  if (to === "owner") return from === "ceo";
  if (from === "ceo") return to === "team_leader";
  if (to === "ceo") return from === "team_leader";
  if (from === "team_leader") return (SPECIALISTS as readonly string[]).includes(to);
  if (to === "team_leader") return (SPECIALISTS as readonly string[]).includes(from);
  return PEER_LINKS[from]?.includes(to) ?? false;
}
