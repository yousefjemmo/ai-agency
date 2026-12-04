// Floor plan of the virtual office (units = metres, y is up).
//   Back row (z -9 … -2.5): CEO office | Team Leader office | meeting room
//   Corridor at z = -1.2
//   Open workspace (5 desks), presentation room (right), lounge (front left)
export type P = [number, number]; // x, z

export type Home = {
  /** Where the agent sits while working (chair). */
  seat: P;
  /** Where the agent stands while idle. */
  stand: P;
  /** Route from the stand point out to the corridor (last point is on the corridor). */
  exit: P[];
  /** Where a visitor stands to talk to this agent. */
  visitor: P;
  desk: P;
  /** "office" = private glass office, "open" = open workspace desk. */
  kind: "office" | "open";
};

export const CORRIDOR_Z = -1.2;

/** Open-plan desk. Row 0 is next to the corridor, row 1 further forward (staggered so labels don't overlap). */
const openDesk = (x: number, row: 0 | 1 = 0): Home => {
  const z = row === 0 ? 0.55 : 4.3;
  return {
    seat: [x, z],
    stand: [x, z - 0.8],
    exit: [[x, CORRIDOR_Z]],
    visitor: [x + 1.15, z - 0.1],
    desk: [x, z + 0.9],
    kind: "open",
  };
};

const office = (deskX: number, doorX: number): Home => ({
  seat: [deskX, -7.35],
  stand: [deskX + 1.1, -7.0],
  exit: [[doorX, -6.2], [doorX, -2.5], [doorX, CORRIDOR_Z]],
  visitor: [deskX + 0.2, -4.9],
  desk: [deskX, -6.45],
  kind: "office",
});

export const HOMES: Record<string, Home> = {
  ceo: office(-10, -7.6),
  team_leader: office(-3.4, -1.0),
  searcher: openDesk(-10.0, 1),
  researcher: openDesk(-10.0, 0),
  planner: openDesk(-6.4, 1),
  web_designer: openDesk(-2.6, 0),
  copywriter: openDesk(1.2, 1),
  editor: openDesk(4.9, 0),
};

/** Rooms you can walk to (entry route from the corridor, then the spot). */
export const ROOMS: Record<string, { entry: P[]; spots: P[]; face: P }> = {
  meeting: {
    entry: [[6.5, CORRIDOR_Z], [6.5, -2.5]],
    spots: [[5.0, -3.9], [6.5, -3.9], [8.0, -3.9], [5.0, -7.4], [6.5, -7.4], [8.0, -7.4], [3.7, -5.65]],
    face: [6.5, -5.65],
  },
  presentation: {
    entry: [[10.6, CORRIDOR_Z], [10.6, 0.2]],
    spots: [[12.0, 4.2]],
    face: [9.5, 4.2],
  },
};

export const AGENT_COLORS: Record<string, string> = {
  ceo: "#1e293b",
  team_leader: "#4f46e5",
  searcher: "#8b5cf6",
  researcher: "#0ea5e9",
  planner: "#10b981",
  web_designer: "#f97316",
  copywriter: "#ec4899",
  editor: "#ca8a04",
};

/** Route from an agent's stand point to a target (another agent's visitor spot or a room). */
export function routeTo(from: string, target: string, slot = 0): { path: P[]; face: P } | null {
  const h = HOMES[from];
  if (!h) return null;
  const out: P[] = [h.stand, ...h.exit];
  const fromCorr = out[out.length - 1];
  if (HOMES[target]) {
    const t = HOMES[target];
    const tCorr = t.exit[t.exit.length - 1];
    if (tCorr[0] !== fromCorr[0]) out.push(tCorr);
    const back = [...t.exit].reverse().slice(1);
    // For private offices, enter through the door before stepping to the visitor spot.
    out.push(...back.filter((p) => p[1] > -6), t.visitor);
    return { path: dedupe(out), face: t.seat };
  }
  const room = ROOMS[target];
  if (!room) return null;
  const rCorr = room.entry[0];
  if (rCorr[0] !== fromCorr[0]) out.push(rCorr);
  out.push(...room.entry.slice(1), room.spots[slot % room.spots.length]);
  return { path: dedupe(out), face: room.face };
}

function dedupe(ps: P[]): P[] {
  return ps.filter((p, i) => i === 0 || p[0] !== ps[i - 1][0] || p[1] !== ps[i - 1][1]);
}
