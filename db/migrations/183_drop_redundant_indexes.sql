-- Every one of these indexes is the same as another index or constraint on its table, or a leading
-- part of one, so dropping it changes no query plan. Each insert still had to write them, and the
-- busiest tables paid the most: a task event went to three copies of (task_id, created_at[, id]),
-- and every context history item to two copies of (window_id, ordinal).

-- Covered by idx_task_events_task_created_id_archive (task_id, created_at, id), which serves both
-- sort directions.
DROP INDEX IF EXISTS idx_task_events_task;
DROP INDEX IF EXISTS idx_task_events_task_created_id;

-- Covered by idx_task_messages_task_created_id_archive (task_id, created_at, id).
DROP INDEX IF EXISTS idx_task_messages_task;

-- Same columns as the UNIQUE (window_id, ordinal) constraint.
DROP INDEX IF EXISTS idx_task_context_history_window_ordinal;

-- Covered by idx_tasks_environment_trashed_created and idx_tasks_environment_folder_order.
DROP INDEX IF EXISTS idx_tasks_environment;

-- Same columns as the table's UNIQUE constraint or primary key.
DROP INDEX IF EXISTS idx_task_workflow_messages_workflow_no;
DROP INDEX IF EXISTS idx_task_workflow_agents_workflow;
DROP INDEX IF EXISTS idx_connector_pairings_binding_user;
DROP INDEX IF EXISTS idx_connector_pairings_binding_external;
DROP INDEX IF EXISTS idx_workspace_source_connections_workspace;
DROP INDEX IF EXISTS idx_source_file_links_environment;
