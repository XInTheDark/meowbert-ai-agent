import { loadRecurringRunAccountability } from "@meowbert/backend-core/tasks/recurring-run-accountability";
import * as db from "../../lib/db.js";
import { getPromptEntitlementStatus, type PromptEntitlementStatus } from "../billing/entitlements.js";
import { recordUserFreeMessageEvent } from "../billing/subscriptions.js";

export class RecurringRunAccountabilityError extends Error {
  readonly statusCode = 409;

  constructor() {
    super("Recurring task execution requires an accountable user.");
    this.name = "RecurringRunAccountabilityError";
  }
}

export class RecurringRunEntitlementError extends Error {
  readonly entitlement: PromptEntitlementStatus;
  readonly statusCode = 429;

  constructor(entitlement: PromptEntitlementStatus) {
    super(entitlement.reason ?? "Recurring task prompt entitlement exceeded.");
    this.name = "RecurringRunEntitlementError";
    this.entitlement = entitlement;
  }
}

export async function resolveRecurringRunPromptEntitlement(taskId: string): Promise<{
  accountableUserId: string;
  entitlement: PromptEntitlementStatus;
}> {
  const accountability = await loadRecurringRunAccountability(db, taskId, { lock: false });
  if (accountability.kind === "not_recurring") {
    throw new Error("Task is not recurring");
  }
  if (accountability.kind === "no_accountable_user") {
    throw new RecurringRunAccountabilityError();
  }
  const accountableUserId = accountability.userId;

  const entitlement = await getPromptEntitlementStatus(accountableUserId);
  if (!entitlement.allowed) {
    throw new RecurringRunEntitlementError(entitlement);
  }

  return {
    accountableUserId,
    entitlement
  };
}

export async function recordRecurringRunPromptUsageIfRequired(input: {
  taskId: string;
  accountableUserId: string;
  entitlement: PromptEntitlementStatus;
}): Promise<void> {
  if (input.entitlement.mode !== "free") {
    return;
  }

  await recordUserFreeMessageEvent({
    userId: input.accountableUserId,
    taskId: input.taskId,
    taskMessageId: null
  });
}
