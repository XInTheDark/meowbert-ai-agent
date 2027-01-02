import type {
  AdminAntigravityCredential,
  AntigravityQuotaFamily,
  AntigravityRotationSettings,
  RankedAntigravityAccount
} from "@meowbert/shared";
import { antigravityQuotaFamily, rankAntigravityAccounts } from "@meowbert/shared/antigravity-rotation";
import { chooseAntigravityAccount, NO_ANTIGRAVITY_ACCOUNTS_IN_USE } from "@meowbert/shared/antigravity-account-choice";

export interface FamilyRanking {
  family: AntigravityQuotaFamily;
  label: string;
  ranked: RankedAntigravityAccount[];
  /** The account the next run would use, by the same rules as the worker; null when every account is out. */
  nextId: string | null;
}

export interface FamilyStatus extends RankedAntigravityAccount {
  family: AntigravityQuotaFamily;
  label: string;
  isNext: boolean;
}

/**
 * Ranks accounts with the same rules the worker uses, once per model family Google reports quota for.
 * The panel cannot see running sessions, so it shows the pick for when nothing is running.
 */
export function previewRotation(
  credentials: AdminAntigravityCredential[],
  settings: AntigravityRotationSettings,
  now: number
): FamilyRanking[] {
  const labels = new Map<AntigravityQuotaFamily, string>();
  for (const group of credentials.flatMap((credential) => credential.quota.groups ?? [])) {
    const family = antigravityQuotaFamily(group.name);
    if (!labels.has(family)) labels.set(family, group.name);
  }
  const accounts = credentials.map((credential, position) => ({
    id: credential.id,
    included: credential.rotationIncluded,
    position,
    groups: credential.quota.groups,
    checkedAt: credential.quota.checkedAt,
    cooldowns: credential.quota.cooldowns,
    lastPickedAt: credential.lastPickedAt
  }));
  const current = credentials.find((credential) => credential.rotationCurrentSince !== null);
  const inUse = {
    ...NO_ANTIGRAVITY_ACCOUNTS_IN_USE,
    currentId: current?.id ?? null,
    currentSinceMs: current?.rotationCurrentSince ? Date.parse(current.rotationCurrentSince) : null
  };
  return [...labels].map(([family, label]) => {
    const ranked = rankAntigravityAccounts({ accounts, settings, family, now });
    const choice = chooseAntigravityAccount({
      strategy: settings.strategy,
      maxConcurrentAccounts: settings.maxConcurrentAccounts,
      ranked,
      inUse,
      preferId: null,
      avoidIds: new Set(),
      now
    });
    return { family, label, ranked, nextId: choice.kind === "use" ? choice.id : null };
  });
}

export function accountFamilyStatuses(rankings: FamilyRanking[], credentialId: string): FamilyStatus[] {
  return rankings.flatMap(({ family, label, ranked, nextId }) => {
    const entry = ranked.find((candidate) => candidate.id === credentialId);
    return entry ? [{ ...entry, family, label, isNext: entry.id === nextId }] : [];
  });
}
