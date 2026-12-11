import type { MemoryFileEntry, MemoryHistoryStep } from "@meowbert/shared/memory-history-types";
import { formatDateTime } from "../../../lib/utils";

type StepOrigin = Pick<MemoryHistoryStep, "source" | "title" | "userId" | "userName">;

// "today at 14:02", "yesterday at 09:15", or the full date.
export function formatWhen(input: string, now = new Date()): string {
  const date = new Date(input);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return formatDateTime(input);
}

export function dayLabel(input: string, now = new Date()): string {
  const days = Math.round((startOfDay(now) - startOfDay(new Date(input))) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(input).toLocaleDateString(undefined, { dateStyle: "medium" });
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export function stepTitle(step: StepOrigin, myUserId: string | null): string {
  if (step.source !== "user") return step.title;
  const who = step.userId && step.userId === myUserId ? "You" : step.userName ?? "Someone";
  return `${who} ${step.title.charAt(0).toLowerCase()}${step.title.slice(1)}`;
}

export function changedByText(file: MemoryFileEntry, myUserId: string | null): string {
  const change = file.lastChange;
  if (!change) return `Changed ${formatWhen(file.modifiedAt)}`;
  const when = formatWhen(change.at);
  if (change.source === "task") return `Changed ${when} by the task “${change.title}”`;
  if (change.source === "refresh") return `Changed ${when} by a memory refresh`;
  if (change.source === "restore") return `Restored ${when}`;
  if (change.source === "user") {
    return `Changed ${when} by ${change.userId && change.userId === myUserId ? "you" : change.userName ?? "someone"}`;
  }
  return `Changed ${when}`;
}

export function countText(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
