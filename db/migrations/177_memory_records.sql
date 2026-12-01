-- Memory records: settled points (decisions, instructions, constraints, resources, facts,
-- procedures, approaches ruled out, open questions) kept as rows instead of lines in a Markdown
-- file. A key names one point within its scope; changing a point supersedes its row with a new
-- version, so history stays and only one version is active. Pinned records are loaded into every
-- run; the rest are found with memory_query.
CREATE TABLE memory_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('workspace', 'project', 'task')),
  key text NOT NULL,
  type text NOT NULL CHECK (type IN ('decision', 'instruction', 'constraint', 'resource', 'fact', 'procedure', 'ruled_out', 'open_question')),
  value text NOT NULL,
  pinned boolean NOT NULL,
  source text NOT NULL CHECK (source IN ('user', 'task', 'check')),
  source_detail text,
  source_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  source_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  link text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'retired')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  retired_reason text,
  -- Filled by the worker with the Memory embedding model; recomputed when the config changes.
  embedding real[],
  embedding_config_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (scope = 'workspace' AND project_id IS NULL AND task_id IS NULL)
    OR (scope = 'project' AND project_id IS NOT NULL AND task_id IS NULL)
    OR (scope = 'task' AND project_id IS NOT NULL AND task_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX memory_records_active_key
  ON memory_records (
    workspace_id,
    COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(task_id, '00000000-0000-0000-0000-000000000000'::uuid),
    key
  )
  WHERE status = 'active';

CREATE INDEX memory_records_scope_lookup ON memory_records (workspace_id, project_id, status);
CREATE INDEX memory_records_task_lookup ON memory_records (task_id) WHERE task_id IS NOT NULL;
CREATE INDEX memory_records_key_history ON memory_records (workspace_id, key, created_at);
