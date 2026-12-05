-- A workspace's packvcs setup. The rclone config is encrypted with the server secret. The row stays
-- after the config is removed, so the installation id survives and the next run deletes its copy.
CREATE TABLE IF NOT EXISTS workspace_packvcs_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  rclone_config_encrypted text,
  repositories text,
  installation_id text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
