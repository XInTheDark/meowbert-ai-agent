import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "../../lib/db.js";

/** Every rotation pick and quota check holds this lock, so two workers never start different accounts at once. */
const AGY_ROTATION_LOCK = 819205020;
// A crashed worker's leases lapse after this long; live ones are renewed well before.
const LEASE_TTL_SQL = "interval '3 minutes'";

export type AgyLeasePurpose = "session" | "probe";

/** A running agy process signed in as one account. Release it once the process has stopped or gone idle. */
export interface AgyAccountLease {
  credentialId: string;
  /** True when taking this lease moved smart rotation onto a different account. */
  switchedAccount: boolean;
  release: () => Promise<void>;
}

const heldLeases = new Map<string, { credentialId: string; purpose: AgyLeasePurpose }>();
let renewing: Promise<void> | null = null;

export function withRotationLock<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [AGY_ROTATION_LOCK]);
    await client.query("DELETE FROM antigravity_account_leases WHERE expires_at <= now()");
    return fn(client);
  });
}

/** Records a lease inside the rotation lock. Call holdLease with the id once the transaction commits. */
export async function insertLease(client: PoolClient, credentialId: string, purpose: AgyLeasePurpose): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO antigravity_account_leases (id, credential_id, purpose, expires_at)
     VALUES ($1, $2, $3, now() + ${LEASE_TTL_SQL})`,
    [id, credentialId, purpose]
  );
  return id;
}

async function releaseLease(id: string): Promise<void> {
  heldLeases.delete(id);
  // A renewal already under way could write the row back after the delete.
  await renewing?.catch(() => undefined);
  // If this fails the row lapses on its own, since nothing renews it any more.
  await query("DELETE FROM antigravity_account_leases WHERE id = $1", [id]).catch((error) => {
    console.warn("[agy-acp] Could not release an Antigravity account lease", {
      error: error instanceof Error ? error.message : String(error)
    });
  });
}

export function holdLease(input: {
  id: string;
  credentialId: string;
  purpose: AgyLeasePurpose;
  switchedAccount?: boolean;
}): AgyAccountLease {
  heldLeases.set(input.id, { credentialId: input.credentialId, purpose: input.purpose });
  let released: Promise<void> | null = null;
  return {
    credentialId: input.credentialId,
    switchedAccount: input.switchedAccount ?? false,
    release: () => (released ??= releaseLease(input.id))
  };
}

/** Keeps this worker's leases alive, and puts back any that lapsed while the worker was stalled. */
export function renewHeldLeases(): Promise<void> {
  if (heldLeases.size === 0) return Promise.resolve();
  const current = writeHeldLeases([...heldLeases]).finally(() => {
    if (renewing === current) renewing = null;
  });
  renewing = current;
  return current;
}

async function writeHeldLeases(entries: Array<[string, { credentialId: string; purpose: AgyLeasePurpose }]>): Promise<void> {
  await query(
    `INSERT INTO antigravity_account_leases (id, credential_id, purpose, expires_at)
     SELECT held.id, held.credential_id, held.purpose, now() + ${LEASE_TTL_SQL}
       FROM unnest($1::uuid[], $2::uuid[], $3::text[]) AS held(id, credential_id, purpose)
       JOIN antigravity_credentials credential ON credential.id = held.credential_id
     ON CONFLICT (id) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
    [
      entries.map(([id]) => id),
      entries.map(([, lease]) => lease.credentialId),
      entries.map(([, lease]) => lease.purpose)
    ]
  );
}
