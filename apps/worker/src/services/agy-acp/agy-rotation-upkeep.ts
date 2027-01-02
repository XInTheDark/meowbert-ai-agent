import { renewHeldLeases } from "./agy-account-leases.js";
import { loadCurrentRotationAccount, loadRotationSettings } from "./agy-rotation-state.js";
import { agySessionPool } from "./agy-session-pool.js";

const UPKEEP_INTERVAL_MS = 30_000;

/**
 * Parked sessions hold no lease, so another worker can switch accounts while they sit idle.
 * Once that happens, this worker stops the ones still signed in as the old account.
 */
async function evictParkedSessionsOffCurrentAccount(): Promise<void> {
  if (agySessionPool.size === 0) return;
  const settings = await loadRotationSettings();
  if (!settings.enabled || settings.maxConcurrentAccounts !== 1) return;
  const current = await loadCurrentRotationAccount();
  if (current) agySessionPool.evictOtherAccounts(current);
}

async function runUpkeep(): Promise<void> {
  await renewHeldLeases();
  await evictParkedSessionsOffCurrentAccount();
}

export function startAgyRotationUpkeepLoop(): { stop: () => Promise<void> } {
  let pending: Promise<void> | null = null;
  const run = () => {
    pending ??= runUpkeep()
      .catch((error) => console.error("[agy-acp] Antigravity rotation upkeep failed", error))
      .finally(() => { pending = null; });
  };
  const timer = setInterval(run, UPKEEP_INTERVAL_MS);
  timer.unref?.();
  return { stop: async () => { clearInterval(timer); await pending; } };
}
