import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FolderPlus, Search } from "lucide-react";
import { normalizeWorkspaceType } from "@meowbert/shared/workspace-type";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import type { Project } from "../../lib/types";
import { useOptionalAppRuntime, useWorkspaceCodeFolders } from "../../task/useWorkspaceCodeFolders";
import { ArchivedProjectsPanel } from "./projects/ArchivedProjectsPanel";
import { NewProjectControl } from "./projects/NewProjectControl";
import { prefetchProject } from "./projects/prefetchProject";
import { ProjectAdminOptionsDialog } from "./projects/ProjectAdminOptionsDialog";
import { ProjectCard } from "./projects/ProjectCard";
import { useProjectCardMenu } from "./projects/useProjectCardMenu";
import { useProjectCreation } from "./projects/useProjectCreation";

type SortKey = "updated_at" | "created_at" | "name";

function sortProjects(projects: Project[], search: string, sortKey: SortKey): Project[] {
  const query = search.trim().toLowerCase();
  const list = query ? projects.filter((project) => project.name.toLowerCase().includes(query)) : [...projects];
  const sortValue = (project: Project) => sortKey === "updated_at" ? (project.updated_at ?? project.created_at ?? "") : (project.created_at ?? "");
  return list.sort((a, b) => sortKey === "name" ? a.name.localeCompare(b.name) : sortValue(b).localeCompare(sortValue(a)));
}

export function ProjectIndexPage() {
  const workspaceApp = useWorkspaceApp();
  const { activeWorkspaceId, api, setFlash, user, workspaces } = workspaceApp;
  const { capabilities } = useOptionalAppRuntime();
  const projects = workspaceApp.projects ?? workspaceApp.environments;
  const patchProject = workspaceApp.patchProject ?? workspaceApp.patchEnvironment;
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const isCodeWorkspace = normalizeWorkspaceType(activeWorkspace?.workspaceType) === "code";
  const showCodeFolders = isCodeWorkspace && capabilities.isDesktop;
  const codeFolders = useWorkspaceCodeFolders(showCodeFolders);
  const navigate = useNavigate();
  const creation = useProjectCreation(workspaceApp.createProject ?? workspaceApp.createEnvironment);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("updated_at");
  const cardMenu = useProjectCardMenu();
  const [adminOptionsProject, setAdminOptionsProject] = useState<Project | null>(null);

  const sorted = useMemo(() => sortProjects(projects, search, sortKey), [projects, search, sortKey]);
  const activeProjects = sorted.filter((project) => project.status !== "archived");
  const archivedProjects = sorted.filter((project) => project.status === "archived");

  async function updateProject(project: Project, patch: { name?: string; status?: "active" | "archived" }, successText: string): Promise<void> {
    setBusyProjectId(project.id);
    try {
      await patchProject(project.id, patch);
      setFlash({ tone: "success", text: successText });
    } catch (err) {
      creation.setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyProjectId(null);
    }
  }

  function renderCard(project: Project) {
    const base = `/app/${activeWorkspaceId}/projects/${project.id}`;
    const archived = project.status === "archived";
    return (
      <ProjectCard
        key={project.id}
        project={project}
        busy={busyProjectId === project.id || codeFolders.isBusy}
        isMenuOpen={cardMenu.openMenuProjectId === project.id}
        onMenuOpenChange={(open) => cardMenu.setMenuOpen(project.id, open)}
        onOpen={() => navigate(base)}
        onPrefetch={() => prefetchProject(api, activeWorkspaceId, project)}
        onNewTask={() => navigate(`${base}/tasks/new`)}
        onOpenFiles={() => navigate(`${base}/files`)}
        onOpenSettings={() => navigate(`${base}/settings`)}
        onOpenAdminOptions={user?.is_super_admin === true ? () => setAdminOptionsProject(project) : undefined}
        hostFolders={showCodeFolders ? (codeFolders.foldersByProjectId.get(project.id) ?? []) : undefined}
        otherProjects={showCodeFolders ? activeProjects.filter((candidate) => candidate.id !== project.id) : undefined}
        onAddHostFolder={showCodeFolders && !archived ? () => void codeFolders.addFolderToProject(project.id) : undefined}
        onMoveHostFolder={showCodeFolders ? codeFolders.moveFolderToProject : undefined}
        onUnlinkHostFolder={showCodeFolders ? codeFolders.unlinkFolder : undefined}
        onRevealHostFolder={showCodeFolders ? codeFolders.revealFolder : undefined}
        onRename={(name) => updateProject(project, { name }, "Project renamed.")}
        onToggleArchived={() => void updateProject(
          project,
          { status: archived ? "active" : "archived" },
          archived ? "Project restored." : "Project archived."
        )}
      />
    );
  }

  return (
    <section className="workbench-page">
      <div className="workbench-header">
        <h1 className="workbench-title">Projects</h1>
        <div className="workbench-actions">
          {showCodeFolders ? (
            <button
              type="button"
              className="btn ghost"
              disabled={codeFolders.isBusy}
              onClick={() => void codeFolders.openFolder()}
            >
              <FolderPlus size={15} aria-hidden="true" /> Open folder
            </button>
          ) : null}
          <NewProjectControl creation={creation} />
        </div>
      </div>

      <div className="workbench-toolbar">
        <div className="workbench-search">
          <Search size={15} aria-hidden="true" />
          <input placeholder="Search projects" aria-label="Search projects" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </div>
        <select className="btn ghost env-sort-select" aria-label="Sort projects" value={sortKey}
          onChange={(event) => setSortKey(event.target.value as SortKey)}>
          <option value="updated_at">Recently updated</option>
          <option value="created_at">Recently created</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>

      {creation.error && <p className="error-text">{creation.error}</p>}

      <div className="project-index-grid">
        {activeProjects.map(renderCard)}
        {archivedProjects.length > 0 ? (
          <ArchivedProjectsPanel count={archivedProjects.length}>{archivedProjects.map(renderCard)}</ArchivedProjectsPanel>
        ) : null}
        {sorted.length === 0 ? (
          <article className="workbench-empty">
            {search ? <h4>No projects match &ldquo;{search}&rdquo;</h4> : <h4>{showCodeFolders ? "Open a folder to start coding" : "Create your first project"}</h4>}
            {search ? null : (
              <p>
                {showCodeFolders
                  ? "Select any folder on your computer to automatically create a project and link it, or create an empty project."
                  : "Projects hold the files, context and tasks for one piece of work."}
              </p>
            )}
          </article>
        ) : null}
      </div>
      {adminOptionsProject ? (
        <ProjectAdminOptionsDialog api={api} projectId={adminOptionsProject.id} projectName={adminOptionsProject.name}
          onClose={() => setAdminOptionsProject(null)} />
      ) : null}
    </section>
  );
}

export const EnvironmentIndexPage = ProjectIndexPage;
