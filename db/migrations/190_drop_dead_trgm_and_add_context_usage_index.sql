-- Drop legacy PostgreSQL trigram search indexes left behind after migration 092
-- moved task/message search to Meilisearch. No query uses ILIKE or trigram operators
-- on task_messages or tasks.title, yet idx_task_messages_text_trgm serialized every
-- tool message's entire content_json blob into GIN trigrams on every INSERT.
DROP INDEX IF EXISTS idx_task_messages_text_trgm;
DROP INDEX IF EXISTS idx_tasks_title_trgm;

-- Partial indexes so GET /tasks/:id and loadLastIdleCompactionAt can locate the latest
-- context_usage and idle-compaction log rows in O(log N) instead of scanning every event
-- belonging to a long-running task.
CREATE INDEX IF NOT EXISTS idx_task_events_context_usage_latest
  ON task_events (task_id, created_at DESC, id DESC)
  WHERE type = 'context_usage';

CREATE INDEX IF NOT EXISTS idx_task_events_context_usage_actual_latest
  ON task_events (task_id, created_at DESC, id DESC)
  WHERE type = 'context_usage' AND (payload_json ->> 'source') = 'actual';

CREATE INDEX IF NOT EXISTS idx_task_events_idle_compaction_log_latest
  ON task_events (task_id, created_at DESC, id DESC)
  WHERE type = 'log' AND (payload_json ->> 'trigger') = 'idle';
