-- Phase 5: two-factor login, engine self-checks.

ALTER TABLE owner_account ADD COLUMN totp_secret text;
ALTER TABLE owner_account ADD COLUMN totp_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE owner_account ADD COLUMN totp_last_step bigint NOT NULL DEFAULT 0;
-- Hashes of one-time recovery codes.
ALTER TABLE owner_account ADD COLUMN recovery_codes text[] NOT NULL DEFAULT '{}';

-- A session that passed the password but still needs the authenticator code.
ALTER TABLE sessions ADD COLUMN mfa_pending boolean NOT NULL DEFAULT false;

-- Results of the engine's start-up checks (Claude Code, browser, storage).
ALTER TABLE engine_status ADD COLUMN checks jsonb NOT NULL DEFAULT '{}'::jsonb;
