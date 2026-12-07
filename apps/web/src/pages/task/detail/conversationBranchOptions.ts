import type { TaskConversationBranchOption } from "../../../lib/types";

function normalizeBranchIndex(value: number | string, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Branch options with every index coerced to a number, since the API may send them as strings. */
export function normalizeBranchOptions(
  input: Record<string, TaskConversationBranchOption>
): Record<string, TaskConversationBranchOption> {
  const next: Record<string, TaskConversationBranchOption> = {};

  for (const [messageId, option] of Object.entries(input)) {
    const items = option.items.map((item) => ({
      ...item,
      index: normalizeBranchIndex(item.index)
    }));
    next[messageId] = {
      current_index: normalizeBranchIndex(option.current_index, -1),
      sibling_count: normalizeBranchIndex(option.sibling_count, items.length),
      items
    };
  }

  return next;
}
