-- The Searcher agent and the Leads list (businesses found on Google Maps, waiting for the owner's choice).

INSERT INTO agents (id, name, role, model, reports_to, sort_order, active, status)
VALUES ('searcher', 'Searcher', 'Finds businesses without a website on Google Maps and puts them on your Leads list.',
        'sonnet', 'team_leader', 3, true, 'offline')
ON CONFLICT (id) DO NOTHING;
UPDATE agents SET sort_order = sort_order + 1 WHERE id IN ('researcher', 'planner', 'web_designer', 'copywriter', 'editor');

-- One row per search the Searcher runs (also used for the daily safety limit).
CREATE TABLE lead_searches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id       uuid REFERENCES tasks(id) ON DELETE SET NULL,
  keyword       text NOT NULL,
  city          text NOT NULL,
  max_results   integer NOT NULL,
  engine_job_id text,
  status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  found         integer,
  kept          integer,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);

CREATE TABLE leads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  search_id     uuid REFERENCES lead_searches(id) ON DELETE SET NULL,
  name          text NOT NULL,
  category      text,
  address       text,
  postal_code   text,
  city          text,
  phone         text,
  maps_url      text,
  rating        numeric(2,1),
  review_count  integer,
  website       text,
  website_kind  text NOT NULL CHECK (website_kind IN ('none', 'social_only')),
  opening_hours text,
  place_id      text,
  dedupe_key    text NOT NULL UNIQUE,
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'started', 'dismissed')),
  project_id    uuid REFERENCES projects(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz
);
CREATE INDEX leads_status_idx ON leads(status, created_at DESC);
