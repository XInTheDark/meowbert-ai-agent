import { FormEvent, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SettingToggle } from "../../components/settings/SettingToggle";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import {
  getTaskAssistantMessageDisplayPreferencesForUser,
  getTaskUiPreferencesForUser
} from "../../task/taskPagePreferences";

export function UserPreferencesPage() {
  const {
    api,
    user,
    activeWorkspaceId,
    refreshWorkspaces,
    setFlash
  } = useWorkspaceApp();
  const navigate = useNavigate();
  const taskUiPreferences = useMemo(() => getTaskUiPreferencesForUser(user), [user?.task_page_preferences]);
  const taskAssistantMessageDisplayPreferences = useMemo(
    () => getTaskAssistantMessageDisplayPreferencesForUser(user),
    [user?.task_page_preferences]
  );
  const [enableThreadsPopup, setEnableThreadsPopup] = useState(taskUiPreferences.enableThreadsPopup);
  const [sendWithShiftEnter, setSendWithShiftEnter] = useState(taskUiPreferences.sendWithShiftEnter);
  const [collapseLongMessages, setCollapseLongMessages] = useState(
    taskAssistantMessageDisplayPreferences.collapseLongMessages
  );
  const [showThoughts, setShowThoughts] = useState(taskAssistantMessageDisplayPreferences.showThoughts);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnableThreadsPopup(taskUiPreferences.enableThreadsPopup);
    setSendWithShiftEnter(taskUiPreferences.sendWithShiftEnter);
    setCollapseLongMessages(taskAssistantMessageDisplayPreferences.collapseLongMessages);
    setShowThoughts(taskAssistantMessageDisplayPreferences.showThoughts);
  }, [
    taskAssistantMessageDisplayPreferences.collapseLongMessages,
    taskAssistantMessageDisplayPreferences.showThoughts,
    taskUiPreferences.enableThreadsPopup,
    taskUiPreferences.sendWithShiftEnter
  ]);

  if (!activeWorkspaceId) {
    return (
      <section className="page-content settings-page">
        <article className="section-card empty-card">
          <h3>Preferences unavailable</h3>
          <p>Select a workspace before editing preferences.</p>
        </article>
      </section>
    );
  }

  async function savePreferences(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setIsSaving(true);

    try {
      await api.patch("/api/auth/preferences", {
        taskPagePreferences: {
          assistantMessageDisplay: {
            collapseLongMessages,
            showThoughts
          },
          ui: {
            enableThreadsPopup,
            sendWithShiftEnter
          }
        }
      });
      await refreshWorkspaces();
      setFlash({ tone: "success", text: "Preferences saved." });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="page-content settings-page">
      <article className="section-card">
        <div className="section-head">
          <h3>Preferences</h3>
          <button className="btn ghost" onClick={() => navigate(`/app/${activeWorkspaceId}/projects`)}>
            Back to Workspace
          </button>
        </div>

        <form className="stack-form" onSubmit={savePreferences}>
          <div className="setting-toggle-list">
            <SettingToggle
              label="Selection actions"
              description="Shows quote and thread actions when you select text inside an assistant reply."
              checked={enableThreadsPopup}
              disabled={isSaving}
              onChange={setEnableThreadsPopup}
            />
            <SettingToggle
              label="Send with Cmd/Ctrl+Enter"
              description={<>Plain <kbd>Enter</kbd> then inserts a newline.</>}
              checked={sendWithShiftEnter}
              disabled={isSaving}
              onChange={setSendWithShiftEnter}
            />
            <SettingToggle
              label="Collapse long messages"
              description="Long messages start shortened, with a Read more control to expand them."
              checked={collapseLongMessages}
              disabled={isSaving}
              onChange={setCollapseLongMessages}
            />
            <SettingToggle
              label="Show thoughts"
              description="Shows reasoning summaries, and the live thinking indicator while a task is running."
              checked={showThoughts}
              disabled={isSaving}
              onChange={setShowThoughts}
            />
          </div>

          {error ? <p className="error-text">{error}</p> : null}

          <div className="row-actions" style={{ justifyContent: "flex-end" }}>
            <button className="btn primary" type="submit" disabled={isSaving}>
              {isSaving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </article>
    </section>
  );
}
