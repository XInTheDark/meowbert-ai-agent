import type { TaskDetail } from "../../../lib/types";
import { useVisibleInterval } from "../../../hooks/useVisibleInterval";

export function useLocalTaskPolling(task: TaskDetail["task"] | undefined, refresh: () => Promise<void>): void {
  const waiting = task?.status === "queued" && task.execution_target?.kind === "local";
  useVisibleInterval(refresh, waiting ? 5_000 : null);
}
