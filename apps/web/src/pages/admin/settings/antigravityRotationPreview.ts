import type {
  AdminAntigravityCredential,
  AntigravityQuotaFamily,
  AntigravityRotationSettings,
  RankedAntigravityAccount
} from "@meowbert/shared";
import { antigravityQuotaFamily, rankAntigravityAccounts } from "@meowbert/shared/antigravity-rotation";

export interface FamilyRanking {
  family: AntigravityQuotaFamily;
  label: string;
  ranked: RankedAntigravityAccount[];
}

export interface FamilyStatus extends RankedAntigravityAccount {
  family: AntigravityQuotaFamily;
  label: string;
  isNext: boolean;
}

/** Ranks accounts with the same rules the worker uses, once per model family Google reports quota for. */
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
  return [...labels].map(([family, label]) => ({
    family, label, ranked: rankAntigravityAccounts({ accounts, settings, family, now })
  }));
}

export function accountFamilyStatuses(rankings: FamilyRanking[], credentialId: string): FamilyStatus[] {
  return rankings.flatMap(({ family, label, ranked }) => {
    const index = ranked.findIndex((entry) => entry.id === credentialId);
    const entry = ranked[index];
    return entry ? [{ ...entry, family, label, isNext: index === 0 && entry.availability !== "blocked" }] : [];
  });
}
