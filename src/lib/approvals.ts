// The owner approval system. This is the ONLY code path that records approvals,
// and it is only called from owner-authenticated server actions. Agents
// (Phase 2+) can create approval *requests* but never decisions.
import type { Sql, Tx } from "./db";
import { logEvent } from "./events";
import { sendMessage } from "./messages";

export type ContentGate = "design_pdf" | "pitch_text";
export type ActionGate = "build_website" | "publish_website";
export type Gate = "opportunity" | ContentGate | ActionGate;
export type Decision = "approved" | "rejected" | "changes_requested";

export const GATE_LABELS: Record<Gate, string> = {
  opportunity: "Business opportunity",
  design_pdf: "PDF website design",
  pitch_text: "Pitch text",
  build_website: "Build the real website",
  publish_website: "Publish the website",
};

export class ApprovalError extends Error {}

/** Requests the owner's decision. Only the CEO presents work to the owner. */
export async function requestApproval(
  sql: Sql,
  r: { projectId: string; gate: ContentGate; deliverableId: string; requestedBy: string; summary?: string },
) {
  if (r.requestedBy !== "ceo") throw new ApprovalError("Only the CEO can present work to the owner.");
  return sql.begin(async (tx) => {
    const [d] = await tx`SELECT kind, project_id FROM deliverables WHERE id = ${r.deliverableId}`;
    if (!d || d.project_id !== r.projectId || d.kind !== r.gate) {
      throw new ApprovalError("The deliverable does not match this project and gate.");
    }
    const [project] = await tx`SELECT status FROM projects WHERE id = ${r.projectId} FOR UPDATE`;
    if (!project) throw new ApprovalError("Project not found.");
    if (project.status === "rejected") throw new ApprovalError("This business was rejected by the owner.");
    // A newer version replaces an open request for the same gate.
    await tx`UPDATE approval_requests SET status = 'withdrawn', decided_at = now()
             WHERE project_id = ${r.projectId} AND gate = ${r.gate} AND status = 'pending'`;
    const [req] = await tx`
      INSERT INTO approval_requests (project_id, gate, deliverable_id, requested_by, summary)
      VALUES (${r.projectId}, ${r.gate}, ${r.deliverableId}, ${r.requestedBy}, ${r.summary ?? null})
      RETURNING id`;
    await tx`UPDATE projects SET status = 'awaiting_owner_approval', updated_at = now() WHERE id = ${r.projectId}`;
    await logEvent(tx, { actor: r.requestedBy, type: "approval_requested", projectId: r.projectId, payload: { gate: r.gate } });
    return req.id as string;
  });
}

/** The owner decides on a pending request. */
export async function decide(sql: Sql, d: { requestId: string; decision: Decision; comment?: string | null }) {
  const comment = d.comment?.trim() || null;
  if (d.decision === "changes_requested" && !comment) {
    throw new ApprovalError("Please describe the changes you want.");
  }
  return sql.begin(async (tx) => {
    const [req] = await tx`
      SELECT r.*, dl.version AS deliverable_version
      FROM approval_requests r LEFT JOIN deliverables dl ON dl.id = r.deliverable_id
      WHERE r.id = ${d.requestId} FOR UPDATE OF r`;
    if (!req) throw new ApprovalError("Approval request not found.");
    if (req.status !== "pending") throw new ApprovalError("This request was already decided or withdrawn.");

    await tx`UPDATE approval_requests SET status = 'decided', decided_at = now() WHERE id = ${req.id}`;
    await tx`
      INSERT INTO approval_decisions (request_id, project_id, gate, deliverable_id, deliverable_version, decision, comment)
      VALUES (${req.id}, ${req.project_id}, ${req.gate}, ${req.deliverable_id}, ${req.deliverable_version}, ${d.decision}, ${comment})`;

    if (d.decision === "rejected") {
      await rejectProjectInTx(tx, req.project_id);
    } else {
      await recomputeProjectStatus(tx, req.project_id);
    }

    const label = GATE_LABELS[req.gate as Gate];
    const verb = { approved: "approved", rejected: "rejected", changes_requested: "requested changes to" }[d.decision];
    await sendMessage(tx, {
      from: "owner",
      to: "ceo",
      kind: "system",
      projectId: req.project_id,
      body: `Owner ${verb} the ${label}${req.deliverable_version ? ` (version ${req.deliverable_version})` : ""}.${comment ? ` Comment: ${comment}` : ""}`,
    });
    await logEvent(tx, {
      actor: "owner",
      type: "approval_decided",
      projectId: req.project_id,
      payload: { gate: req.gate, decision: d.decision },
    });
  });
}

/** The owner rejects a business entirely (no request needed). */
export async function rejectOpportunity(sql: Sql, projectId: string, comment?: string | null) {
  return sql.begin(async (tx) => {
    const [p] = await tx`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
    if (!p) throw new ApprovalError("Project not found.");
    await tx`
      INSERT INTO approval_decisions (project_id, gate, decision, comment)
      VALUES (${projectId}, 'opportunity', 'rejected', ${comment?.trim() || null})`;
    await rejectProjectInTx(tx, projectId);
    await sendMessage(tx, {
      from: "owner", to: "ceo", kind: "system", projectId,
      body: `Owner rejected this business. Stop all work on it.${comment ? ` Comment: ${comment}` : ""}`,
    });
    await logEvent(tx, { actor: "owner", type: "opportunity_rejected", projectId });
  });
}

async function rejectProjectInTx(tx: Tx, projectId: string) {
  await tx`UPDATE approval_requests SET status = 'withdrawn', decided_at = now()
           WHERE project_id = ${projectId} AND status = 'pending'`;
  await tx`UPDATE tasks SET status = 'cancelled', finished_at = now()
           WHERE project_id = ${projectId} AND status IN ('pending', 'assigned', 'in_progress', 'under_review')`;
  await tx`UPDATE projects SET status = 'rejected', updated_at = now() WHERE id = ${projectId}`;
}

export type GateState = {
  gate: Gate;
  decision: Decision | null;
  decidedAt: Date | null;
  /** For content gates: is the approval for the newest version of the deliverable? */
  current: boolean;
  pending: boolean;
};

export async function gateStates(sql: Sql | Tx, projectId: string): Promise<Record<Gate, GateState>> {
  const rows = await sql`
    SELECT g.gate,
           d.decision, d.decided_at, d.deliverable_version,
           (SELECT max(version) FROM deliverables dl WHERE dl.project_id = ${projectId} AND dl.kind = g.gate) AS latest_version,
           EXISTS (SELECT 1 FROM approval_requests r WHERE r.project_id = ${projectId} AND r.gate = g.gate AND r.status = 'pending') AS pending
    FROM unnest(ARRAY['opportunity','design_pdf','pitch_text','build_website','publish_website']) AS g(gate)
    LEFT JOIN LATERAL (
      SELECT decision, decided_at, deliverable_version FROM approval_decisions
      WHERE project_id = ${projectId} AND gate = g.gate
      ORDER BY id DESC LIMIT 1
    ) d ON true`;
  const out = {} as Record<Gate, GateState>;
  for (const r of rows) {
    const isContent = r.gate === "design_pdf" || r.gate === "pitch_text";
    out[r.gate as Gate] = {
      gate: r.gate,
      decision: r.decision ?? null,
      decidedAt: r.decided_at ?? null,
      current: !isContent || (r.decision !== null && r.deliverable_version === r.latest_version),
      pending: r.pending,
    };
  }
  return out;
}

function isApproved(s: GateState) {
  return s.decision === "approved" && s.current;
}

async function recomputeProjectStatus(tx: Tx, projectId: string) {
  const states = await gateStates(tx, projectId);
  const anyPending = Object.values(states).some((s) => s.pending);
  const changesOutstanding =
    states.design_pdf.decision === "changes_requested" || states.pitch_text.decision === "changes_requested";
  let status: string;
  if (anyPending) status = "awaiting_owner_approval";
  else if (isApproved(states.design_pdf) && isApproved(states.pitch_text)) status = "approved";
  else if (changesOutstanding) status = "in_progress"; // the team is reworking something
  else status = "under_review"; // the team is still preparing the remaining deliverables
  await tx`UPDATE projects SET status = ${status}, updated_at = now() WHERE id = ${projectId}`;
}

/** Why an action gate can't be authorized yet, or null if it can. */
export function actionGateBlocker(gate: ActionGate, states: Record<Gate, GateState>): string | null {
  if (states.opportunity.decision === "rejected") return "This business was rejected.";
  if (gate === "build_website") {
    if (!isApproved(states.design_pdf)) return "Approve the latest PDF design first.";
    if (!isApproved(states.pitch_text)) return "Approve the latest pitch text first.";
    if (states.build_website.decision === "approved") return "Already authorized.";
    return null;
  }
  if (states.build_website.decision !== "approved") return "Authorize building the website first.";
  if (states.publish_website.decision === "approved") return "Already authorized.";
  return null;
}

/** The owner authorizes building or publishing the real website. */
export async function authorizeActionGate(sql: Sql, projectId: string, gate: ActionGate, comment?: string | null) {
  return sql.begin(async (tx) => {
    await tx`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
    const blocker = actionGateBlocker(gate, await gateStates(tx, projectId));
    if (blocker) throw new ApprovalError(blocker);
    await tx`
      INSERT INTO approval_decisions (project_id, gate, decision, comment)
      VALUES (${projectId}, ${gate}, 'approved', ${comment?.trim() || null})`;
    await sendMessage(tx, {
      from: "owner", to: "ceo", kind: "system", projectId,
      body: `Owner authorized: ${GATE_LABELS[gate]}.${comment ? ` Comment: ${comment}` : ""}`,
    });
    await logEvent(tx, { actor: "owner", type: "gate_authorized", projectId, payload: { gate } });
  });
}
