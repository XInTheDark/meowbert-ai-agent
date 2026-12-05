import type { WorkspacePackvcsSettings } from "@meowbert/shared";
import { FormEvent, useEffect, useState } from "react";
import type { PackvcsAction } from "./useWorkspacePackvcs";

const CONFIG_PLACEHOLDER = "[gdrive]\ntype = drive\nscope = drive.file\ntoken = {...}";

function RcloneConfigField(props: { remotes: string[]; value: string; disabled: boolean; onChange: (value: string) => void }) {
  const saved = props.remotes.length > 0;
  return (
    <label>
      <strong>rclone.conf</strong>
      <p className="hint-text">
        {saved
          ? `Saved, with ${props.remotes.length === 1 ? "remote" : "remotes"} ${props.remotes.join(", ")}. Paste a new file to replace it. `
          : <>Paste the whole file. <code>rclone config file</code> shows where it is. </>}
        Any task in this workspace can read it. For Google Drive, the <code>drive.file</code> scope limits it to files rclone created.
      </p>
      <textarea
        className="mono-input"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder={saved ? "" : CONFIG_PLACEHOLDER}
        rows={saved ? 4 : 8}
        spellCheck={false}
        autoComplete="off"
        disabled={props.disabled}
      />
    </label>
  );
}

export function PackvcsSetupForm(props: {
  settings: WorkspacePackvcsSettings;
  pending: PackvcsAction | null;
  error: string | null;
  onSave: (body: { rcloneConfig: string | null; repositories: string | null }) => Promise<boolean>;
  onRemove: () => void;
}) {
  const { settings, pending } = props;
  const [config, setConfig] = useState("");
  const [repositories, setRepositories] = useState(settings.repositories ?? "");
  // A save, removal or copy replaces the saved values, so the drafts start over from them.
  useEffect(() => {
    setConfig("");
    setRepositories(settings.repositories ?? "");
  }, [settings]);
  const busy = pending !== null;
  const changed = config.trim() !== "" || repositories.trim() !== (settings.repositories ?? "");

  function submit(event: FormEvent): void {
    event.preventDefault();
    void props.onSave({ rcloneConfig: config.trim() ? config : null, repositories: repositories.trim() || null });
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <RcloneConfigField remotes={settings.remotes} value={config} disabled={busy} onChange={setConfig} />
      <label>
        <strong>Repository folder</strong>
        <p className="hint-text">Optional. Where tasks create new repositories.</p>
        <input
          className="mono-input"
          value={repositories}
          onChange={(event) => setRepositories(event.target.value)}
          placeholder="rclone://gdrive:repos"
          spellCheck={false}
          autoComplete="off"
          disabled={busy}
        />
      </label>
      {settings.configured && settings.installationId ? (
        <div>
          <strong>Installation ID</strong>
          <p className="hint-text">
            Every project here compacts as this one installation. For a repository created elsewhere, add the ID to its designated compactors.
          </p>
          <code className="selectable-id">{settings.installationId}</code>
        </div>
      ) : null}
      {props.error ? <p className="error-text">{props.error}</p> : null}
      <div className="row-actions" style={{ justifyContent: "flex-end" }}>
        {settings.configured ? (
          <button className="btn ghost danger-outline" type="button" disabled={busy} onClick={props.onRemove}>
            {pending === "remove" ? "Removing..." : "Remove"}
          </button>
        ) : null}
        <button className="btn primary" type="submit" disabled={busy || !changed || (!settings.configured && !config.trim())}>
          {pending === "save" ? "Saving..." : "Save"}
        </button>
      </div>
    </form>
  );
}
