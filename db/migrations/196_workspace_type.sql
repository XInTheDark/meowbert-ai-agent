-- Add workspace_type ('standard' | 'code') so desktop users can create folder-first coding workspaces
-- without changing the underlying workspace -> project -> task hierarchy.
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS workspace_type text NOT NULL DEFAULT 'standard'
  CHECK (workspace_type IN ('standard', 'code'));

CREATE INDEX IF NOT EXISTS host_folder_links_workspace_idx
  ON host_folder_links (workspace_id)
  WHERE task_id IS NULL;
