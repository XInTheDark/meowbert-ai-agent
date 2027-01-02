import {
  antigravityQuotaFamily,
  chooseAntigravityAccount,
  rankAntigravityAccounts,
  type RankedAntigravityAccount
} from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { holdLease, insertLease, withRotationLock, type AgyAccountLease } from "./agy-account-leases.js";
import { checkQuotaAfterFailure } from "./agy-quota-refresh.js";
import { loadRotationSettings, loadRotationState, markRotationPick } from "./agy-rotation-state.js";

// Long enough for the next quota check to replace the guess with a real reset time.
const QUOTA_COOLDOWN_SECONDS = 10 * 60;
const QUOTA_ERROR_PATTERN = /quota|rate.?limit|usage limit|weekly limit|resource.?exhausted|too many requests|\b429\b/i;
const BUSY_POLL_MS = 5_000;
const MAX_BUSY_WAIT_MS = 15 * 60_000;

export function isAgyQuotaError(message: string): boolean {
  return QUOTA_ERROR_PATTERN.test(message);
}

function noAccountError(ranked: RankedAntigravityAccount[]): Error {
  if (ranked.length === 0) {
    return new Error("No Antigravity account is included in rotation. Include one in Admin -> Antigravity.");
  }
  const next = ranked.map((account) => account.availableAt).filter((value): value is string => value !== null).sort()[0];
  return new Error(`Every Antigravity account in rotation is out of quota.${next ? ` The next one resets at ${next}.` : ""}`);
}

function busyAccountError(maxConcurrentAccounts: number | null): Error {
  const limitLabel = maxConcurrentAccounts === 1
    ? "one Antigravity account at a time"
    : `at most ${maxConcurrentAccounts ?? 1} Antigravity accounts at a time`;
  return new Error(
    `Rotation allows ${limitLabel}, and every active account is out of quota for this model. `
    + `Other runs on them did not finish within ${MAX_BUSY_WAIT_MS / 60_000} minutes, so no other account could start.`
  );
}

function waitForPoll(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("Aborted."));
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, BUSY_POLL_MS);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type PickAttempt =
  | { kind: "picked"; lease: AgyAccountLease | null }
  | { kind: "busy"; maxConcurrentAccounts: number | null };

async function tryPickAccount(input: RotationPickInput): Promise<PickAttempt> {
  const outcome = await withRotationLock(async (client) => {
    const settings = await loadRotationSettings(client);
    if (!settings.enabled) return null;
    const state = await loadRotationState(client);
    const ranked = rankAntigravityAccounts({
      accounts: state.accounts,
      settings,
      family: antigravityQuotaFamily(input.model),
      now: state.now
    });
    const choice = chooseAntigravityAccount({
      strategy: settings.strategy,
      maxConcurrentAccounts: settings.maxConcurrentAccounts,
      ranked,
      inUse: state.inUse,
      preferId: input.preferCredentialId,
      avoidIds: input.avoidCredentialIds,
      now: state.now
    });
    if (choice.kind === "none") throw noAccountError(ranked);
    if (choice.kind === "wait") return { kind: "busy" as const, maxConcurrentAccounts: settings.maxConcurrentAccounts };
    await markRotationPick(client, {
      credentialId: choice.id,
      needsKickstart: choice.needsKickstart,
      becomesCurrent: choice.becomesCurrent
    });
    return {
      kind: "picked" as const,
      choice,
      singleAccountMode: settings.maxConcurrentAccounts === 1,
      leaseId: await insertLease(client, choice.id, "session")
    };
  });
  if (outcome === null) return { kind: "picked", lease: null };
  if (outcome.kind === "busy") return outcome;
  const { choice, leaseId, singleAccountMode } = outcome;
  return {
    kind: "picked",
    lease: holdLease({
      id: leaseId,
      credentialId: choice.id,
      purpose: "session",
      switchedAccount: singleAccountMode && choice.becomesCurrent
    })
  };
}

interface RotationPickInput {
  model: string | null;
  /** The account of a parked session for this task, kept when it still fits. */
  preferCredentialId: string | null;
  avoidCredentialIds: ReadonlySet<string>;
  signal?: AbortSignal;
}

/**
 * Leases the account the next session should use, or returns null when rotation is off and the selected
 * account applies. Under smart rotation this waits while another account is still running.
 */
export async function acquireRotationCredential(input: RotationPickInput): Promise<AgyAccountLease | null> {
  const deadline = Date.now() + MAX_BUSY_WAIT_MS;
  for (;;) {
    const attempt = await tryPickAccount(input);
    if (attempt.kind === "picked") return attempt.lease;
    if (Date.now() >= deadline) throw busyAccountError(attempt.maxConcurrentAccounts);
    await waitForPoll(input.signal);
  }
}

/** Sets aside an account that ran out of quota. Returns whether rotation should move to another account. */
export async function recordRotationFailure(input: {
  credentialId: string;
  model: string | null;
  message: string;
}): Promise<boolean> {
  if (!isAgyQuotaError(input.message)) return false;
  const settings = await loadRotationSettings();
  if (!settings.enabled) return false;
  await query(
    `UPDATE antigravity_credentials
        SET quota_cooldowns_json = quota_cooldowns_json || jsonb_build_object($2::text, $3::text),
            quota_next_check_at = now()
      WHERE id = $1`,
    [
      input.credentialId,
      antigravityQuotaFamily(input.model),
      new Date(Date.now() + QUOTA_COOLDOWN_SECONDS * 1000).toISOString()
    ]
  );
  // Read the real quota right away so rotation records the actual reset time instead of relying on the 10m cooldown.
  await checkQuotaAfterFailure(input.credentialId).catch((error) => {
    console.warn("[agy-acp] Could not check Antigravity quota after a quota error", {
      error: error instanceof Error ? error.message : String(error)
    });
  });
  return true;
}
