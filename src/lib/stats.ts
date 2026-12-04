import type { Sql } from "./db";

export type DashboardStats = {
  businesses: number; new_leads: number; confirmed_no_website: number; researched: number; briefs: number; pdfs: number;
  pitch_texts: number; under_review: number; awaiting_owner: number; approved: number; active: number;
  pending_tasks: number; deals_won: number; won_revenue: number; open_approved: number;
};

export async function dashboardStats(sql: Sql): Promise<DashboardStats> {
  const [r] = await sql`
    SELECT
      (SELECT count(*) FROM businesses)::int AS businesses,
      (SELECT count(*) FROM leads WHERE status = 'new')::int AS new_leads,
      (SELECT count(*) FROM businesses WHERE website_status IN ('none', 'broken'))::int AS confirmed_no_website,
      (SELECT count(DISTINCT project_id) FROM deliverables WHERE kind = 'research_report')::int AS researched,
      (SELECT count(DISTINCT project_id) FROM deliverables WHERE kind = 'design_brief')::int AS briefs,
      (SELECT count(DISTINCT project_id) FROM deliverables WHERE kind = 'design_pdf')::int AS pdfs,
      (SELECT count(DISTINCT project_id) FROM deliverables WHERE kind = 'pitch_text')::int AS pitch_texts,
      (SELECT count(*) FROM projects WHERE status = 'under_review')::int AS under_review,
      (SELECT count(*) FROM approval_requests WHERE status = 'pending')::int AS awaiting_owner,
      (SELECT count(*) FROM projects WHERE status = 'approved')::int AS approved,
      (SELECT count(*) FROM projects WHERE status NOT IN ('approved', 'rejected'))::int AS active,
      (SELECT count(*) FROM tasks WHERE status IN ('pending', 'assigned'))::int AS pending_tasks,
      (SELECT count(*) FROM projects WHERE deal_status = 'won')::int AS deals_won,
      (SELECT coalesce(sum(agreed_price), 0) FROM projects WHERE deal_status = 'won')::float AS won_revenue,
      (SELECT count(*) FROM projects WHERE status = 'approved' AND deal_status = 'open')::int AS open_approved`;
  return r as unknown as DashboardStats;
}
