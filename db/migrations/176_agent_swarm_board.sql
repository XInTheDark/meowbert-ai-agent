-- Agent Swarm board: one list of work items per swarm, read and written by the leader and its lanes
-- with the board tool and shown in the task header. Items are numbered per swarm and never deleted;
-- finished work is marked done or dropped.
CREATE TABLE task_swarm_board_items (
  swarm_task_id uuid NOT NULL REFERENCES task_swarms(task_id) ON DELETE CASCADE,
  item_number integer NOT NULL CHECK (item_number > 0),
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('todo', 'doing', 'blocked', 'done', 'dropped')),
  -- A lane's task, or the leader's (the swarm task); null when unassigned.
  owner_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  detail text,
  outputs text,
  created_by_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  updated_by_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (swarm_task_id, item_number)
);
