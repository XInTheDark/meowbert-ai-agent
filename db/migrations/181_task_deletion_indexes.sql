-- Deleting a task removes its messages and context one row at a time, and Postgres looks up what
-- refers to each row. Without an index that starts with the referring column, every lookup reads the
-- whole table: deleting one 720-message task took 8 seconds with 300,000 messages stored.
CREATE INDEX IF NOT EXISTS idx_task_messages_parent
  ON task_messages (parent_message_id) WHERE parent_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_messages_edited_from
  ON task_messages (edited_from_message_id) WHERE edited_from_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_message_revisions_message
  ON task_message_revisions (message_id);

CREATE INDEX IF NOT EXISTS idx_task_context_nodes_visible_message_id
  ON task_context_nodes (visible_message_id) WHERE visible_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_context_nodes_parent_node_id
  ON task_context_nodes (parent_node_id) WHERE parent_node_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_context_nodes_snapshot_window
  ON task_context_nodes (snapshot_window_id) WHERE snapshot_window_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_task_context_windows_context_node
  ON task_context_windows (context_node_id);
CREATE INDEX IF NOT EXISTS idx_task_context_windows_branch_leaf
  ON task_context_windows (branch_leaf_message_id) WHERE branch_leaf_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_context_windows_parent
  ON task_context_windows (parent_window_id) WHERE parent_window_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_task_context_history_items_context_node
  ON task_context_history_items (context_node_id);
CREATE INDEX IF NOT EXISTS idx_task_context_history_items_source_message
  ON task_context_history_items (source_message_id) WHERE source_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_context_notes_context_node
  ON task_context_notes (context_node_id);

CREATE INDEX IF NOT EXISTS idx_user_token_usage_events_run
  ON user_token_usage_events (run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_task_run_dispatches_task
  ON task_run_dispatches (task_id);
CREATE INDEX IF NOT EXISTS idx_task_run_deliveries_task
  ON task_run_deliveries (task_id);

-- An open task reads its artifacts every few seconds while it runs.
CREATE INDEX IF NOT EXISTS idx_task_artifacts_task
  ON task_artifacts (task_id, created_at DESC);
