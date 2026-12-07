import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { UserProfile, Workspace } from "../../../lib/types";

/** The signed-in user and the workspaces they can open. */
export function useWorkspaceAccount(api: ApiClient) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  const refreshWorkspaces = useCallback(async (): Promise<void> => {
    const me = await api.get<{ user: UserProfile; workspaces: Workspace[] }>("/api/auth/me");
    setUser(me.user);
    setWorkspaces(me.workspaces);
    api.primeGet?.("/api/auth/me", me);
  }, [api]);

  return { user, setUser, workspaces, setWorkspaces, refreshWorkspaces };
}
