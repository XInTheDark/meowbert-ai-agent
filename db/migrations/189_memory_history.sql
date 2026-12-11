-- Memory history: versions of each workspace's Memory files and records, kept in a git
-- repository per workspace and copied to workspace storage with packvcs. Off until an admin
-- turns it on.
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS memory_history_enabled boolean NOT NULL DEFAULT false;

-- Workspaces whose newest history steps still have to be copied to storage.
CREATE TABLE IF NOT EXISTS memory_history_pushes (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  attempt_after timestamptz NOT NULL DEFAULT now(),
  -- Set after old steps are dropped, so the copy on storage is overwritten rather than extended.
  force boolean NOT NULL DEFAULT false,
  last_error text
);

CREATE INDEX IF NOT EXISTS memory_history_pushes_due ON memory_history_pushes (attempt_after);
