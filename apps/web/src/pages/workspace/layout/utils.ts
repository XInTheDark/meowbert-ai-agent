export const LAST_WORKSPACE_KEY = "meowbert_last_workspace";
export function loadLastWorkspaceId(): string | null {
  try {
    const value = localStorage.getItem(LAST_WORKSPACE_KEY);
    return value && value.trim().length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function saveLastWorkspaceId(workspaceId: string): void {
  try {
    localStorage.setItem(LAST_WORKSPACE_KEY, workspaceId);
  } catch {
    // Last workspace is only a convenience fallback for /app.
  }
}

export function clearLastWorkspaceId(): void {
  try {
    localStorage.removeItem(LAST_WORKSPACE_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return target.isContentEditable
    || target.tagName === "INPUT"
    || target.tagName === "TEXTAREA"
    || target.tagName === "SELECT";
}

export function dispatchDesktopUploadRequest(): void {
  window.dispatchEvent(new CustomEvent("meowbert:request-upload"));
}
