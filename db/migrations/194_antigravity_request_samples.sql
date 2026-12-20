-- One row per Antigravity model request, read from agy's conversation store while a run is going.
-- The admin cache lifetime monitor groups these by how long the session sat idle before the request.
-- The worker's retention loop deletes rows after 30 days.
CREATE TABLE IF NOT EXISTS antigravity_request_samples (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  credential_id uuid NOT NULL REFERENCES antigravity_credentials(id) ON DELETE CASCADE,
  model text NOT NULL,
  occurred_at timestamptz NOT NULL,
  -- Seconds since the previous request of the same ACP session finished; null for a session's first request.
  idle_seconds double precision CHECK (idle_seconds IS NULL OR idle_seconds >= 0),
  uncached_input_tokens integer NOT NULL CHECK (uncached_input_tokens >= 0),
  cached_input_tokens integer NOT NULL CHECK (cached_input_tokens >= 0),
  cache_write_input_tokens integer NOT NULL CHECK (cache_write_input_tokens >= 0),
  output_tokens integer NOT NULL CHECK (output_tokens >= 0),
  -- Whether the prompt's requests added up to the total ACP returned; null when the prompt returned none.
  totals_match boolean
);

CREATE INDEX IF NOT EXISTS antigravity_request_samples_occurred_idx
  ON antigravity_request_samples (occurred_at);
