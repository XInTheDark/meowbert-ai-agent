import { LoadingIndicator } from "../../components/LoadingIndicator";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";

/** Shown by project pages that have no project to work with, saying which of the reasons applies. */
export function ProjectUnavailable(props: { purpose: string }) {
  const { activeProjectId, activeEnvironmentId, isEnvironmentsLoading } = useWorkspaceApp();
  if (isEnvironmentsLoading) {
    return <LoadingIndicator center size={28} label="Loading project…" />;
  }
  const requestedProjectId = activeProjectId ?? activeEnvironmentId;
  return (
    <section className="page-content">
      <article className="section-card empty-card">
        <h3>{requestedProjectId ? "Project not available" : "No project selected"}</h3>
        <p>
          {requestedProjectId
            ? "It may have been deleted, you may not have access, or it could not be loaded. Reload the page to try again."
            : `Select a project to ${props.purpose}.`}
        </p>
      </article>
    </section>
  );
}
