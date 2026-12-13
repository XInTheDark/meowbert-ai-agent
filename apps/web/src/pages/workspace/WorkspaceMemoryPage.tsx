import { workspaceFileFeatures } from "@meowbert/shared/workspace-file-features";
import { normalizeWorkspaceFileHost } from "@meowbert/shared/workspace-file-host";
import { useCallback, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { InlineProgressBar } from "../../components/InlineProgressBar";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { MemoryBrowser } from "./memory/MemoryBrowser";
import { MemoryHistoryView } from "./memory/history/MemoryHistoryView";
import { useMemoryOverview } from "./memory/useMemoryOverview";
import { useMemoryScope } from "./memory/useMemoryScope";
import "../../styles/memory.css";

// Which workspace is shown, and whether its files can be reached from here.
function useMemoryWorkspace() {
  const app = useWorkspaceApp();
  const workspace = app.workspaces?.find((item) => item.id === app.activeWorkspaceId);
  const fileHost = normalizeWorkspaceFileHost(workspace?.fileHost);
  const features = workspaceFileFeatures(fileHost);
  const filesAvailable = features.serverFiles || Boolean(window.meowbertDesktop?.workspaceFiles);
  const filesNote = filesAvailable ? null : "Memory files are on the workspace's device. Open it in Meowbert Desktop there to see them.";
  return { app, features, filesAvailable, filesNote, isOwner: workspace?.role === "owner" };
}

function MemoryOff({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <>
      <div className="memory-head"><h2>Memory</h2></div>
      <p className="muted-text">Memory is off for this workspace, so tasks don't read or save it.</p>
      <div className="memory-actions-end" style={{ justifyContent: "flex-start" }}>
        <button className="btn primary" type="button" onClick={onOpenSettings}>Open Workspace Settings</button>
      </div>
    </>
  );
}

export function WorkspaceMemoryPage() {
  const { app, features, filesAvailable, filesNote, isOwner } = useMemoryWorkspace();
  const { api, activeWorkspaceId: workspaceId, activeProjectId, environments, setFlash, user, workspaceSettings } = app;
  const navigate = useNavigate();
  const scope = useMemoryScope(activeProjectId ?? null, environments);
  const overview = useMemoryOverview({ api, workspaceId, projectId: scope.projectId, filesAvailable });
  const onError = useCallback((text: string) => setFlash({ tone: "error", text }), [setFlash]);
  const projectNames = useMemo(() => new Map(environments.map((project) => [project.id, project.name])), [environments]);

  useEffect(() => {
    if (overview.error) onError(overview.error);
  }, [onError, overview.error]);

  if (overview.loading) return <section className="page-content memory-page"><InlineProgressBar pin="top" /></section>;
  const enabled = overview.memory ? overview.memory.enabled : workspaceSettings?.memoryEnabled !== false;
  if (!enabled) return <section className="page-content memory-page"><MemoryOff onOpenSettings={() => navigate(`/app/${workspaceId}/settings`)} /></section>;

  return (
    <section className="page-content memory-page">
      {scope.history && overview.historyAvailable ? (
        <MemoryHistoryView key={scope.projectId ?? "workspace"} api={api} workspaceId={workspaceId} projectId={scope.projectId}
          scopeName={scope.projectId ? projectNames.get(scope.projectId) ?? "Project" : "workspace"} projectNames={projectNames}
          userId={user?.id ?? null} onClose={scope.closeHistory} onRestored={() => setFlash({ tone: "success", text: "Memory restored." })} onError={onError} />
      ) : (
        <MemoryBrowser key={scope.projectId ?? "workspace"} api={api} workspaceId={workspaceId} projectId={scope.projectId} projects={environments}
          userId={user?.id ?? null} filesNote={filesNote} canRefresh={Boolean(scope.projectId) && features.memorySynthesis} isOwner={isOwner}
          historyAvailable={overview.historyAvailable} latestRefresh={overview.memory?.latestRefresh ?? null}
          onScopeChange={scope.setScope} onOpenHistory={scope.openHistory} onReload={overview.reload}
          onOpenFiles={() => navigate(`/app/${workspaceId}/files?path=${encodeURIComponent(scope.projectId ? `.memory/projects/${scope.projectId}` : ".memory")}`)}
          setFlash={setFlash} onError={onError} />
      )}
    </section>
  );
}
