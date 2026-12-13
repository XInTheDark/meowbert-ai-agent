export type UserAccessMode = "admin_exempt" | "byo" | "subscription" | "free";

/** Whether a user may send a prompt now, which billing mode applies, and the usage behind that answer. */
export interface PromptEntitlementStatus {
  mode: UserAccessMode;
  allowed: boolean;
  reason: string | null;
  freeMessageLimit: number | null;
  freeMessagesUsed: number;
  monthlyWeightedTokenLimit: number;
  monthlyWeightedTokenUsed: number;
  subscriptionUsageLimitExceeded: boolean;
}
