-- Phase 2: agent engine.

-- Which messages each agent has already read. An agent with unread messages
-- gets an "inbox" task.
ALTER TABLE agents ADD COLUMN last_read_message_id bigint NOT NULL DEFAULT 0;
-- Agents that are part of the current build. Phase 3 agents stay inactive.
ALTER TABLE agents ADD COLUMN active boolean NOT NULL DEFAULT false;
UPDATE agents SET active = true WHERE id IN ('ceo', 'team_leader', 'researcher');

-- Retry and correction bookkeeping for tasks.
ALTER TABLE tasks ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN retry_at timestamptz;
ALTER TABLE tasks ADD COLUMN parent_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN instructions text;
ALTER TABLE tasks ADD COLUMN result_summary text;
CREATE INDEX tasks_runnable_idx ON tasks(status, retry_at, created_at);
-- Only one open inbox task per agent at a time.
CREATE UNIQUE INDEX tasks_one_open_inbox_idx ON tasks(agent_id)
  WHERE kind = 'inbox' AND status IN ('pending', 'in_progress');

-- One row per Claude Code process the engine starts.
CREATE TABLE agent_runs (
  id            bigserial PRIMARY KEY,
  task_id       uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent_id      text NOT NULL REFERENCES agents(id),
  model         text NOT NULL,
  status        text NOT NULL DEFAULT 'running'
                CHECK (status IN ('running', 'succeeded', 'failed', 'limited', 'timed_out')),
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  num_turns     integer,
  duration_ms   integer,
  usage         jsonb,
  error         text,
  final_text    text
);
CREATE INDEX agent_runs_agent_idx ON agent_runs(agent_id, started_at DESC);

-- The engine writes a heartbeat so the dashboard knows whether it is running.
CREATE TABLE engine_status (
  id           integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  started_at   timestamptz NOT NULL,
  heartbeat_at timestamptz NOT NULL,
  version      text NOT NULL,
  note         text
);

CREATE INDEX events_project_idx ON events(project_id, id);
CREATE INDEX events_task_idx ON events(task_id, id);
CREATE INDEX messages_recipient_idx ON messages(recipient, id);
