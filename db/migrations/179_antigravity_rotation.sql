ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS antigravity_rotation_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE antigravity_credentials
  ADD COLUMN IF NOT EXISTS rotation_order integer,
  ADD COLUMN IF NOT EXISTS rotation_included boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_picked_at timestamptz,
  ADD COLUMN IF NOT EXISTS quota_groups_json jsonb,
  ADD COLUMN IF NOT EXISTS quota_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS quota_error text,
  ADD COLUMN IF NOT EXISTS quota_cooldowns_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS quota_next_check_at timestamptz NOT NULL DEFAULT now();
