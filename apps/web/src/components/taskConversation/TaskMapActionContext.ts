import { createContext, useContext } from "react";

export const TaskMapActionContext = createContext<(() => void) | null>(null);

export function useOpenTaskMap(): (() => void) | null {
  return useContext(TaskMapActionContext);
}
