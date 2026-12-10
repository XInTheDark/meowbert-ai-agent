-- Thought Persistence Checkpoints (the `.thinking` log) are now off by default. Saving workspace
-- settings stored the old default of true, so clear that value and let those workspaces follow
-- the new default; a workspace that turned the setting off keeps its explicit false.
UPDATE workspace_settings
   SET model_defaults_json = model_defaults_json - 'thoughtPersistenceEnabled'
 WHERE model_defaults_json->'thoughtPersistenceEnabled' = 'true'::jsonb;
