import type { WorkspacePackvcsCopySource } from "@meowbert/shared";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";
import type { Workspace } from "../../../lib/types";
import { LoadingIndicator } from "../../LoadingIndicator";
import { PackvcsCopyForm } from "./PackvcsCopyForm";
import { PackvcsSetupForm } from "./PackvcsSetupForm";
import { useWorkspacePackvcs, type WorkspacePackvcsController, type WorkspacePackvcsData } from "./useWorkspacePackvcs";

const DOCS_URL = "https://xinthedark.github.io/packvcs/stable/";

function OwnerControls(props: { workspaceName: string; data: WorkspacePackvcsData; controller: WorkspacePackvcsController }) {
  const { setFlash } = useWorkspaceApp();
  const { data, controller } = props;

  function announce(saved: Promise<boolean>, text: string): Promise<boolean> {
    return saved.then((ok) => {
      if (ok) setFlash({ tone: "success", text });
      return ok;
    });
  }

  function remove(): void {
    if (!window.confirm(`Remove the packvcs setup from ${props.workspaceName}? The next task run deletes its copy in workspace storage.`)) return;
    void announce(controller.remove(), "packvcs setup removed.");
  }

  function copy(source: WorkspacePackvcsCopySource): void {
    if (data.settings.configured && !window.confirm(`Replace this workspace's packvcs setup with the one from ${source.name}?`)) return;
    void announce(controller.copyFrom(source.workspaceId), `Copied the packvcs setup from ${source.name}.`);
  }

  const { failure, pending } = controller;
  return (
    <>
      {data.copySources.length > 0 ? (
        <PackvcsCopyForm
          sources={data.copySources}
          disabled={pending !== null}
          copying={pending === "copy"}
          error={failure?.action === "copy" ? failure.message : null}
          onCopy={copy}
        />
      ) : null}
      <PackvcsSetupForm
        settings={data.settings}
        pending={pending}
        error={failure && failure.action !== "copy" ? failure.message : null}
        onSave={(body) => announce(controller.save(body), "packvcs setup saved. Tasks use it from their next run.")}
        onRemove={remove}
      />
    </>
  );
}

function MemberSummary({ data }: { data: WorkspacePackvcsData }) {
  return (
    <p className="muted-text">
      {data.settings.configured ? `Set up with ${data.settings.remotes.join(", ")}. ` : "Not set up. "}
      Only owners can change this.
    </p>
  );
}

export function WorkspacePackvcsTab({ workspace }: { workspace: Workspace }) {
  const { api } = useWorkspaceApp();
  const controller = useWorkspacePackvcs(api, workspace.id);
  const { data, failure } = controller;
  const loadError = failure?.action === "load" ? failure.message : null;
  return (
    <div className="stack-form packvcs-settings" style={{ marginTop: "1rem" }}>
      <p className="muted-text">
        Tasks can keep git repositories on Google Drive or other rclone remotes with packvcs.{" "}
        <a href={DOCS_URL} target="_blank" rel="noreferrer">Documentation</a>
      </p>
      {loadError ? <p className="error-text">{loadError}</p> : null}
      {!data ? (loadError ? null : <LoadingIndicator size={20} label="Loading packvcs settings..." />)
        : workspace.role === "owner" ? <OwnerControls workspaceName={workspace.name} data={data} controller={controller} />
          : <MemberSummary data={data} />}
    </div>
  );
}
