-- Phase 3: photos, design pipeline, editor reviews, pricing notes.

UPDATE agents SET active = true WHERE id IN ('planner', 'web_designer', 'copywriter', 'editor');
UPDATE agents SET model = 'sonnet' WHERE id = 'planner';
UPDATE agents SET model = 'opus' WHERE id IN ('web_designer', 'copywriter');
UPDATE agents SET model = 'sonnet' WHERE id = 'editor';
UPDATE agents SET role = 'Plans and delegates the work, checks quality, writes the internal pricing note.' WHERE id = 'team_leader';

-- Photos uploaded by the owner for a project.
CREATE TABLE photos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file_path      text NOT NULL,
  original_name  text,
  mime_type      text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes     integer NOT NULL,
  width          integer,
  height         integer,
  caption        text,
  uploaded_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photos_project_idx ON photos(project_id, uploaded_at);

-- Extra data for deliverables: preview image of a design, HTML source, review verdicts.
ALTER TABLE deliverables ADD COLUMN meta jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Editor reviews are deliverables too.
ALTER TABLE deliverables DROP CONSTRAINT deliverables_kind_check;
ALTER TABLE deliverables ADD CONSTRAINT deliverables_kind_check
  CHECK (kind IN ('research_report', 'design_brief', 'design_pdf', 'pitch_text', 'pricing_note', 'editor_review'));
