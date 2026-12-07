import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { ApiClient } from "../../../lib/api";
import { API_CACHE_TTLS } from "../../../lib/api-cache";
import type { ProjectCanvasSummary, TaskArtifact, TaskArtifactsResponse } from "../../../lib/types";
import { useVisibleInterval } from "../../../hooks/useVisibleInterval";

/** The task's artifacts and canvases, polled while any artifact is still being published. */
export function useTaskArtifacts(input: { api: ApiClient; taskId: string; activeTaskIdRef: MutableRefObject<string> }) {
  const { api, taskId, activeTaskIdRef } = input;
  const [artifacts, setArtifacts] = useState<TaskArtifact[]>([]);
  const [artifactCanvases, setArtifactCanvases] = useState<ProjectCanvasSummary[]>([]);
  const artifactRequestIdRef = useRef(0);

  useEffect(() => {
    artifactRequestIdRef.current += 1;
  }, [taskId]);

  const loadArtifacts = useCallback(async () => {
    if (!taskId) {
      return;
    }

    const requestId = artifactRequestIdRef.current + 1;
    artifactRequestIdRef.current = requestId;
    const isCurrent = () => artifactRequestIdRef.current === requestId && activeTaskIdRef.current === taskId;
    try {
      const snapshot = api.cachedGet?.<TaskArtifactsResponse>(`/api/tasks/${taskId}/artifacts`, {
        ttlMs: API_CACHE_TTLS.taskDetail
      });
      if (snapshot?.data && isCurrent()) {
        setArtifacts(snapshot.data.items);
        setArtifactCanvases(snapshot.data.canvases ?? []);
      }
      const artifactResponse = snapshot
        ? await snapshot.promise
        : await api.get<TaskArtifactsResponse>(`/api/tasks/${taskId}/artifacts`);
      if (!isCurrent()) {
        return;
      }
      setArtifacts(artifactResponse.items);
      setArtifactCanvases(artifactResponse.canvases ?? []);
    } catch (err) {
      if (!isCurrent()) {
        return;
      }
      console.error(err);
      setArtifacts([]);
      setArtifactCanvases([]);
    }
  }, [activeTaskIdRef, api, taskId]);

  const clearArtifacts = useCallback(() => {
    setArtifacts([]);
    setArtifactCanvases([]);
  }, []);

  const hasPendingArtifacts = artifacts.some((artifact) => artifact.publication_state === "pending");
  useVisibleInterval(loadArtifacts, hasPendingArtifacts ? 5_000 : null);

  return { artifacts, artifactCanvases, loadArtifacts, clearArtifacts };
}
