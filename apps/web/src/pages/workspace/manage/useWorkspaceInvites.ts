import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceInviteDetail, WorkspaceInviteSummary } from "../../../lib/types";
import { retainRecordKeys } from "./retainRecordKeys";

function withoutKey<T>(current: Record<string, T>, key: string): Record<string, T> {
  const next = { ...current };
  delete next[key];
  return next;
}

/** The user's pending workspace invites, with each invite's details fetched once as it appears. */
export function useWorkspaceInvites(api: ApiClient) {
  const [invites, setInvites] = useState<WorkspaceInviteSummary[]>([]);
  const [inviteDetailsById, setInviteDetailsById] = useState<Record<string, WorkspaceInviteDetail>>({});
  const [inviteDetailErrorsById, setInviteDetailErrorsById] = useState<Record<string, string>>({});
  const [inviteDetailLoadingById, setInviteDetailLoadingById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const missingInviteIds = invites
      .map((invite) => invite.id)
      .filter((inviteId) => !inviteDetailsById[inviteId] && !inviteDetailLoadingById[inviteId] && !inviteDetailErrorsById[inviteId]);

    if (missingInviteIds.length === 0) {
      return;
    }

    let cancelled = false;
    setInviteDetailLoadingById((current) => ({
      ...current,
      ...Object.fromEntries(missingInviteIds.map((inviteId) => [inviteId, true]))
    }));

    void Promise.all(missingInviteIds.map(async (inviteId) => {
      try {
        const detail = await api.get<WorkspaceInviteDetail>(`/api/workspace-invites/${inviteId}`);
        if (cancelled) {
          return;
        }
        setInviteDetailsById((current) => ({ ...current, [inviteId]: detail }));
        setInviteDetailErrorsById((current) => withoutKey(current, inviteId));
      } catch (err) {
        if (cancelled) {
          return;
        }
        setInviteDetailErrorsById((current) => ({
          ...current,
          [inviteId]: err instanceof Error ? err.message : String(err)
        }));
      } finally {
        if (!cancelled) {
          setInviteDetailLoadingById((current) => ({ ...current, [inviteId]: false }));
        }
      }
    }));

    return () => {
      cancelled = true;
    };
  }, [api, inviteDetailErrorsById, inviteDetailLoadingById, inviteDetailsById, invites]);

  /** Shows a freshly loaded invite list and forgets details of invites that are no longer pending. */
  const applyLoadedInvites = useCallback((items: WorkspaceInviteSummary[]) => {
    setInvites(items);
    setInviteDetailsById((current) => retainRecordKeys(items, current));
    setInviteDetailErrorsById((current) => retainRecordKeys(items, current));
    setInviteDetailLoadingById((current) => retainRecordKeys(items, current));
  }, []);

  return { invites, inviteDetailsById, inviteDetailErrorsById, inviteDetailLoadingById, applyLoadedInvites };
}
