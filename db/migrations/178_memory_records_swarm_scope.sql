-- Memory records get simpler and take over the Agent Swarm board:
-- - no type, and one free-text source instead of four source fields;
-- - a swarm scope shared by a swarm's leader and lanes, with an owner (a lane or the leader);
-- - task scope means the task itself again (a lane's own records), so the task records of swarm
--   tasks, which their lanes shared, become swarm records;
-- - board items become swarm records keyed item-<number>, and the board table goes.

-- Scope checks are replaced below; find them by definition rather than by generated name.
DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
      FROM pg_constraint con
     WHERE con.conrelid = 'memory_records'::regclass
       AND con.contype = 'c'
       AND (pg_get_constraintdef(con.oid) LIKE '%scope%' OR pg_get_constraintdef(con.oid) LIKE '%source%')
  LOOP
    EXECUTE format('ALTER TABLE memory_records DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

UPDATE memory_records SET source = source || ': ' || source_detail WHERE source_detail IS NOT NULL;

ALTER TABLE memory_records
  DROP COLUMN type,
  DROP COLUMN source_detail,
  DROP COLUMN source_task_id,
  DROP COLUMN source_user_id,
  ADD COLUMN owner_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  ADD CONSTRAINT memory_records_source_present CHECK (length(btrim(source)) > 0),
  ADD CONSTRAINT memory_records_scope_valid CHECK (scope IN ('workspace', 'project', 'task', 'swarm')),
  ADD CONSTRAINT memory_records_scope_target CHECK (
    (scope = 'workspace' AND project_id IS NULL AND task_id IS NULL)
    OR (scope = 'project' AND project_id IS NOT NULL AND task_id IS NULL)
    OR (scope IN ('task', 'swarm') AND project_id IS NOT NULL AND task_id IS NOT NULL)
  );

UPDATE memory_records SET scope = 'swarm'
 WHERE scope = 'task' AND task_id IN (SELECT task_id FROM task_swarms);

-- A swarm's records and its leader's own task records share a task id, so scope is part of the key.
DROP INDEX memory_records_active_key;
CREATE UNIQUE INDEX memory_records_active_key
  ON memory_records (
    workspace_id,
    scope,
    COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(task_id, '00000000-0000-0000-0000-000000000000'::uuid),
    key
  )
  WHERE status = 'active';

INSERT INTO memory_records
  (workspace_id, project_id, task_id, scope, key, value, pinned, source, owner_task_id, status, retired_reason, created_at, updated_at)
SELECT task.workspace_id,
       task.environment_id,
       item.swarm_task_id,
       'swarm',
       'item-' || item.item_number,
       left(
         CASE WHEN item.status IN ('done', 'dropped') THEN '' ELSE '[' || item.status || '] ' END
           || item.title
           || COALESCE(E'\n' || item.detail, '')
           || COALESCE(E'\nOutputs: ' || item.outputs, ''),
         800
       ),
       true,
       'swarm board',
       item.owner_task_id,
       CASE WHEN item.status IN ('done', 'dropped') THEN 'retired' ELSE 'active' END,
       CASE WHEN item.status IN ('done', 'dropped') THEN left(item.status || COALESCE(': ' || item.outputs, ''), 500) END,
       item.created_at,
       item.updated_at
  FROM task_swarm_board_items item
  JOIN tasks task ON task.id = item.swarm_task_id
ON CONFLICT DO NOTHING;

DROP TABLE task_swarm_board_items;
