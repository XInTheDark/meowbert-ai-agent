-- Reindex a task only when something the search index stores has changed. Runs also update progress,
-- token counts, scratch state and archive state on the task row, and each of those used to rebuild
-- the task's whole search document.
DROP TRIGGER IF EXISTS trg_task_search_sync_tasks ON tasks;
DROP TRIGGER IF EXISTS trg_task_search_sync_tasks_insert_delete ON tasks;
DROP TRIGGER IF EXISTS trg_task_search_sync_tasks_update ON tasks;

CREATE TRIGGER trg_task_search_sync_tasks_insert_delete
AFTER INSERT OR DELETE ON tasks
FOR EACH ROW EXECUTE FUNCTION enqueue_task_search_sync_from_tasks();

CREATE TRIGGER trg_task_search_sync_tasks_update
AFTER UPDATE ON tasks
FOR EACH ROW
WHEN (
  (OLD.workspace_id, OLD.environment_id, OLD.title, OLD.status, OLD.updated_at, OLD.trashed_at, OLD.folder_id,
   OLD.parent_task_id, OLD.workflow_parent_task_id, OLD.workflow_type, OLD.is_incognito, OLD.is_hidden)
  IS DISTINCT FROM
  (NEW.workspace_id, NEW.environment_id, NEW.title, NEW.status, NEW.updated_at, NEW.trashed_at, NEW.folder_id,
   NEW.parent_task_id, NEW.workflow_parent_task_id, NEW.workflow_type, NEW.is_incognito, NEW.is_hidden)
)
EXECUTE FUNCTION enqueue_task_search_sync_from_tasks();

-- Every task update used to rewrite its project row and hold that row's lock until commit, so tasks
-- running in one project waited on each other. The timestamp only orders the project list, so a
-- rewrite within the same few seconds is skipped.
CREATE OR REPLACE FUNCTION sync_environment_updated_at_from_task()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  activity_at timestamptz := COALESCE(NEW.updated_at, now());
BEGIN
  UPDATE environments
     SET updated_at = activity_at
   WHERE id = NEW.environment_id
     AND updated_at < activity_at - interval '5 seconds';
  RETURN NEW;
END;
$$;
