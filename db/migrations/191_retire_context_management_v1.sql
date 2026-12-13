-- Context management v1 is retired: every task's context session is v2. A task that ran on v1
-- starts a v2 window from its latest compaction summary and the messages after it on its next run.
UPDATE task_context_sessions SET version = 'v2' WHERE version = 'v1';

ALTER TABLE task_context_sessions DROP CONSTRAINT IF EXISTS task_context_sessions_version_check;
ALTER TABLE task_context_sessions ADD CONSTRAINT task_context_sessions_version_check CHECK (version = 'v2');
