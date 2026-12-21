-- A parked Antigravity ACP session the worker had to close while its prompt cache was still warm
-- (worker shutdown, or the idle pool was full). The next run of the task reopens it with ACP
-- session/resume in place of replaying the conversation into a fresh session.
-- One row per task. The worker deletes rows soon after the cache lifetime has passed.
CREATE TABLE IF NOT EXISTS antigravity_acp_sessions (
  task_id uuid PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  credential_id uuid NOT NULL REFERENCES antigravity_credentials(id) ON DELETE CASCADE,
  acp_session_id text NOT NULL,
  agy_model text,
  agy_thinking_level text,
  web_search boolean NOT NULL,
  -- agy's prompt names its home and media directories, so a resumed session reads its cache only
  -- when the profile is rebuilt at the same path.
  profile_root_dir text NOT NULL,
  -- How much of the task's conversation the session holds, and the fingerprint of that part.
  last_input_length integer NOT NULL CHECK (last_input_length >= 0),
  prefix_fingerprint text NOT NULL,
  owned_tail jsonb NOT NULL,
  -- agy's conversation database for the session, gzipped.
  conversation_gzip bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS antigravity_acp_sessions_expires_idx
  ON antigravity_acp_sessions (expires_at);
