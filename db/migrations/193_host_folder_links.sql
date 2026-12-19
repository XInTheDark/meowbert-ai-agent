-- Metadata links to host folders attached to a project's Context or a local task.
-- The actual folder stays on the user's device; removing a row only unlinks it.
CREATE TABLE IF NOT EXISTS host_folder_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  environment_id uuid NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
  task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  grant_id uuid NOT NULL,
  name text NOT NULL,
  host_path text NOT NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS host_folder_links_context_unique
  ON host_folder_links (environment_id, device_id, host_path)
  WHERE task_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS host_folder_links_task_unique
  ON host_folder_links (task_id, device_id, host_path)
  WHERE task_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS host_folder_links_environment_idx
  ON host_folder_links (environment_id)
  WHERE task_id IS NULL;

CREATE INDEX IF NOT EXISTS host_folder_links_task_idx
  ON host_folder_links (task_id)
  WHERE task_id IS NOT NULL;
