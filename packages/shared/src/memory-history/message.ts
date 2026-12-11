import type { MemoryHistorySource } from "./types.js";

// What caused a step, kept as trailers in its commit message.
export interface HistoryStepMeta {
  source: MemoryHistorySource;
  title: string;
  taskId?: string | null;
  runId?: string | null;
  projectId?: string | null;
  userId?: string | null;
}

const SOURCES: readonly MemoryHistorySource[] = ["task", "user", "refresh", "restore", "outside"];
const SUBJECT_MAX_CHARS = 200;

export function formatStepMessage(meta: HistoryStepMeta): string {
  const subject = meta.title.replace(/\s+/g, " ").trim().slice(0, SUBJECT_MAX_CHARS) || "Memory changed";
  const trailers = [
    ["Source", meta.source],
    ["Task", meta.taskId],
    ["Run", meta.runId],
    ["Project", meta.projectId],
    ["User", meta.userId]
  ].flatMap(([name, value]) => (value ? [`Meowbert-${name}: ${value}`] : []));
  return `${subject}\n\n${trailers.join("\n")}\n`;
}

export function parseStepMessage(message: string): Required<Pick<HistoryStepMeta, "source" | "title" | "taskId" | "projectId" | "userId">> {
  const [subject = "", ...rest] = message.split("\n");
  const trailers = new Map<string, string>();
  for (const line of rest) {
    const match = line.match(/^Meowbert-(\w+): (.+)$/);
    if (match) trailers.set(match[1]!, match[2]!.trim());
  }
  const source = trailers.get("Source") as MemoryHistorySource | undefined;
  return {
    source: source && SOURCES.includes(source) ? source : "outside",
    title: subject.trim(),
    taskId: trailers.get("Task") ?? null,
    projectId: trailers.get("Project") ?? null,
    userId: trailers.get("User") ?? null
  };
}
