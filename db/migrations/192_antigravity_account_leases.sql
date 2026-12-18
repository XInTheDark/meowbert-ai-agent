-- One row per running agy process (an ACP session or a quota check) signed in through rotation.
-- Smart rotation reads these to keep the machine on one Antigravity account at a time.
CREATE TABLE IF NOT EXISTS antigravity_account_leases (
  id uuid PRIMARY KEY,
  credential_id uuid NOT NULL REFERENCES antigravity_credentials(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('session', 'probe')),
  acquired_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS antigravity_account_leases_credential_idx
  ON antigravity_account_leases (credential_id);

-- The account smart rotation settled on, and since when. At most one account holds it.
ALTER TABLE antigravity_credentials
  ADD COLUMN IF NOT EXISTS rotation_current_since timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS antigravity_credentials_one_current
  ON antigravity_credentials ((rotation_current_since IS NOT NULL))
  WHERE rotation_current_since IS NOT NULL;
