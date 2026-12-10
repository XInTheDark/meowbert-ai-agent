-- Long Horizon tasks no longer have a Clarify stage: they start in the working phase.
-- Move tasks that were still clarifying into that phase, so a reply or a queued run continues
-- them as the main stage, and drop the retired config flag.
UPDATE task_workflows
   SET phase = 'working',
       updated_at = now()
 WHERE workflow_type = 'long_horizon'
   AND phase = 'clarify';

UPDATE task_workflows
   SET config_json = config_json - 'enableClarifyPhase'
 WHERE config_json ? 'enableClarifyPhase';

-- Runs still open from the Clarify stage finish as main-stage runs.
-- 'long_horizon_clarify' stays allowed in task_runs_run_kind_check for finished runs; no code produces it.
UPDATE task_runs
   SET run_kind = 'long_horizon_main'
 WHERE run_kind = 'long_horizon_clarify'
   AND ended_at IS NULL;
