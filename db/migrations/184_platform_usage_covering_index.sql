-- Quota checks sum a user's platform usage over a window before every model request. With
-- (user_id, occurred_at) alone, each event in the window is another heap read, so the check got
-- slower with every request the user made that month. Carrying weighted_tokens in a platform-only
-- index lets those sums read the index alone.
CREATE INDEX IF NOT EXISTS idx_user_token_usage_events_platform_user_occurred
  ON user_token_usage_events(user_id, occurred_at)
  INCLUDE (weighted_tokens)
  WHERE provider_kind = 'platform';
