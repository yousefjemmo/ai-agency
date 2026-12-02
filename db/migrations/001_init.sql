-- Phase 1: core schema for the AI agency.
-- Every table that records history (approvals, events, messages) is append-only.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Owner login (single owner) and sessions
-- ---------------------------------------------------------------------------
CREATE TABLE owner_account (
  id            integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash text        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text        NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);

-- ---------------------------------------------------------------------------
-- Businesses (posted by the owner)
-- ---------------------------------------------------------------------------
CREATE TABLE businesses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  category        text,
  city            text,
  postal_code     text,
  address         text,
  maps_url        text,
  phone           text,
  email           text,
  opening_hours   text,
  rating          numeric(2,1) CHECK (rating IS NULL OR (rating >= 0 AND rating <= 5)),
  review_count    integer CHECK (review_count IS NULL OR review_count >= 0),
  website_status  text NOT NULL DEFAULT 'unverified'
                  CHECK (website_status IN ('unverified', 'none', 'has_website')),
  website_url     text,
  owner_notes     text,
  research_notes  text,
  dedupe_key      text NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Projects: one per business. Status drives the Kanban board.
-- ---------------------------------------------------------------------------
CREATE TABLE projects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title        text NOT NULL,
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'assigned', 'in_progress', 'under_review',
                                 'completed', 'awaiting_owner_approval', 'approved', 'rejected')),
  -- Sales outcome, set by the owner after talking to the customer.
  deal_status  text NOT NULL DEFAULT 'open' CHECK (deal_status IN ('open', 'won', 'lost')),
  agreed_price numeric(10,2) CHECK (agreed_price IS NULL OR agreed_price >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_status_idx ON projects(status);

-- ---------------------------------------------------------------------------
-- Agents (the AI employees). Status is written only by the agent runtime
-- (Phase 2). Until then every agent is 'offline'.
-- ---------------------------------------------------------------------------
CREATE TABLE agents (
  id               text PRIMARY KEY,
  name             text NOT NULL,
  role             text NOT NULL,
  model            text NOT NULL,
  reports_to       text REFERENCES agents(id),
  sort_order       integer NOT NULL,
  status           text NOT NULL DEFAULT 'offline'
                   CHECK (status IN ('offline', 'idle', 'working', 'waiting_capacity',
                                     'in_meeting', 'error')),
  current_task_id  uuid,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

INSERT INTO agents (id, name, role, model, reports_to, sort_order) VALUES
  ('ceo',          'CEO',            'Your only contact. Takes in businesses and presents results.', 'opus',   NULL,          1),
  ('team_leader',  'Team Leader',    'Plans and delegates the work, checks quality, writes the pricing note.', 'opus', 'ceo', 2),
  ('researcher',   'Researcher',     'Researches the business and checks for an existing website.', 'sonnet', 'team_leader', 3),
  ('planner',      'Planner',        'Writes the website design brief.',                            'sonnet', 'team_leader', 4),
  ('web_designer', 'Web Designer',   'Creates the PDF website design preview.',                     'opus',   'team_leader', 5),
  ('copywriter',   'Copywriter',     'Writes the short German pitch text.',                         'opus',   'team_leader', 6),
  ('editor',       'Editor / QA',    'Checks the PDF and the text, sends work back if needed.',     'sonnet', 'team_leader', 7);

-- ---------------------------------------------------------------------------
-- Tasks (assignments). Used by the agent runtime from Phase 2.
-- ---------------------------------------------------------------------------
CREATE TABLE tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid REFERENCES projects(id) ON DELETE CASCADE,
  agent_id     text NOT NULL REFERENCES agents(id),
  assigned_by  text NOT NULL,
  kind         text NOT NULL,
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'assigned', 'in_progress', 'under_review',
                                 'completed', 'failed', 'cancelled')),
  input        jsonb NOT NULL DEFAULT '{}'::jsonb,
  output       jsonb,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
CREATE INDEX tasks_agent_status_idx ON tasks(agent_id, status);

-- ---------------------------------------------------------------------------
-- Messages between owner and CEO, and between agents. Append-only.
-- Routing rules are enforced in src/lib/hierarchy.ts AND here in the database.
-- ---------------------------------------------------------------------------
CREATE TABLE messages (
  id          bigserial PRIMARY KEY,
  project_id  uuid REFERENCES projects(id) ON DELETE SET NULL,
  sender      text NOT NULL,
  recipient   text NOT NULL,
  kind        text NOT NULL DEFAULT 'chat'
              CHECK (kind IN ('chat', 'assignment', 'report', 'correction_request',
                              'progress', 'escalation', 'meeting', 'system')),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- The owner may only talk to the CEO, and only the CEO may talk to the owner.
  CHECK ((sender <> 'owner' AND recipient <> 'owner')
         OR (sender = 'owner' AND recipient = 'ceo')
         OR (sender = 'ceo' AND recipient = 'owner')
         OR (sender = 'system' AND recipient = 'owner'))
);
CREATE INDEX messages_pair_idx ON messages(sender, recipient, created_at);

-- ---------------------------------------------------------------------------
-- Deliverables (research report, design brief, PDF, pitch text, pricing note).
-- New versions are new rows.
-- ---------------------------------------------------------------------------
CREATE TABLE deliverables (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind        text NOT NULL
              CHECK (kind IN ('research_report', 'design_brief', 'design_pdf',
                              'pitch_text', 'pricing_note')),
  version     integer NOT NULL,
  content     text,
  file_path   text,
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, kind, version)
);

-- ---------------------------------------------------------------------------
-- Approval system.
--   approval_requests: things waiting for the owner.
--   approval_decisions: the owner's decisions. Append-only, never edited.
-- ---------------------------------------------------------------------------
CREATE TABLE approval_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  gate            text NOT NULL
                  CHECK (gate IN ('opportunity', 'design_pdf', 'pitch_text', 'build_website', 'publish_website')),
  deliverable_id  uuid REFERENCES deliverables(id),
  requested_by    text NOT NULL,
  summary         text,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'decided', 'withdrawn')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz
);
-- Only one open request per project and gate.
CREATE UNIQUE INDEX approval_requests_open_idx
  ON approval_requests(project_id, gate) WHERE status = 'pending';

CREATE TABLE approval_decisions (
  id                   bigserial PRIMARY KEY,
  request_id           uuid REFERENCES approval_requests(id),
  project_id           uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  gate                 text NOT NULL
                       CHECK (gate IN ('opportunity', 'design_pdf', 'pitch_text', 'build_website', 'publish_website')),
  deliverable_id       uuid REFERENCES deliverables(id),
  deliverable_version  integer,
  decision             text NOT NULL CHECK (decision IN ('approved', 'rejected', 'changes_requested')),
  comment              text,
  decided_by           text NOT NULL DEFAULT 'owner' CHECK (decided_by = 'owner'),
  decided_at           timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Activity events. Feeds the activity log now and the virtual office later.
-- ---------------------------------------------------------------------------
CREATE TABLE events (
  id          bigserial PRIMARY KEY,
  actor       text NOT NULL,
  project_id  uuid REFERENCES projects(id) ON DELETE SET NULL,
  task_id     uuid REFERENCES tasks(id) ON DELETE SET NULL,
  type        text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_created_idx ON events(created_at DESC);

-- ---------------------------------------------------------------------------
-- Settings (branding, pricing). Key/value.
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value) VALUES
  ('branding', '{"agencyName": "Ihre Agentur", "email": "kontakt@beispiel.de", "phone": "", "website": "", "logoText": "IA"}'),
  ('pricing', '{
     "basePrice": 250,
     "vatMode": "undecided",
     "vatRate": 19,
     "addons": [
       {"id": "extra_page",    "name": "Extra subpage",                        "price": 50,  "priceMax": null, "unit": "each"},
       {"id": "menu_page",     "name": "Menu / price list page",               "price": 50,  "priceMax": null, "unit": "one-time"},
       {"id": "gallery",       "name": "Photo gallery",                        "price": 40,  "priceMax": null, "unit": "one-time"},
       {"id": "contact_form",  "name": "Contact form",                         "price": 30,  "priceMax": null, "unit": "one-time"},
       {"id": "booking",       "name": "Online booking integration",           "price": 80,  "priceMax": 150,  "unit": "one-time"},
       {"id": "second_lang",   "name": "Second language",                      "price": 100, "priceMax": null, "unit": "one-time"},
       {"id": "seo_basic",     "name": "Basic SEO setup",                      "price": 60,  "priceMax": null, "unit": "one-time"},
       {"id": "gbp",           "name": "Google Business Profile optimisation", "price": 50,  "priceMax": null, "unit": "one-time"},
       {"id": "logo",          "name": "Logo design",                          "price": 80,  "priceMax": 150,  "unit": "one-time"},
       {"id": "hosting",       "name": "Domain + hosting (pass-through)",      "price": 8,   "priceMax": 15,   "unit": "per month"},
       {"id": "maintenance",   "name": "Maintenance & updates",                "price": 20,  "priceMax": 40,   "unit": "per month"}
     ]
   }');

-- ---------------------------------------------------------------------------
-- Append-only protection for history tables.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER approval_decisions_append_only
  BEFORE UPDATE OR DELETE ON approval_decisions
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER events_append_only
  BEFORE UPDATE OR DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER messages_append_only
  BEFORE UPDATE OR DELETE ON messages
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
