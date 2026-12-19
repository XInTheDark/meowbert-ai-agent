// Shapes the desktop app hands to the web UI through its preload bridge.

export interface DesktopActiveContext {
  workspaceId: string | null;
  environmentId: string | null;
}

export type { DesktopPickedHostFolder } from "./host-folders.js";

export interface DesktopLocalExecutionSettings {
  liveDriveEnabled?: boolean;
  liveDriveConsents?: Record<string, boolean>;
  workspaceRoots?: Record<string, string>;
  hostFolderGrants?: Record<string, string>;
  defaultMode?: "sandbox" | "host";
  hostConsent?: boolean;
  hostShellEnabled?: boolean;
  computerUseEnabled?: boolean;
  hostBrowserEnabled?: boolean;
  maxConcurrentRuns: number;
  serverBaseUrl: string | null;
  downloadConsent: boolean;
  enabled: boolean;
  deviceId: string;
  storageBackendId: string;
  storageRoot: string | null;
}

export interface DesktopLocalExecutionStatus {
  state: "disabled" | "starting" | "checking" | "downloading" | "running" | "error";
  message: string | null;
  hostReady?: boolean;
  sandboxReady?: boolean;
  runIssues?: Array<{ taskId: string; runId: string; message: string }>;
  sandbox?: {
    image: string | null;
    digest: string | null;
    lastCheckedAt: string | null;
    lastUpdatedAt: string | null;
  };
}

export interface DesktopPickedFile {
  name: string;
  type: string;
  dataBase64: string;
}

export interface DesktopShortcutPreferences {
  quickAgent: string | null;
  commandPalette: string | null;
  newTask: string | null;
  openFiles: string | null;
  uploadFiles: string | null;
  revealFolder: string | null;
}

/** A tab action that the desktop app's menu, links or shortcuts ask the main window's page to carry out. */
export type DesktopTabCommand =
  | { type: "new" }
  | { type: "close" }
  | { type: "reopen" }
  | { type: "next" }
  | { type: "previous" }
  | { type: "back" }
  | { type: "forward" }
  | { type: "open"; route: string; background: boolean };

/** What the main window's page reports about its tabs, so the menu can decide between closing a tab and the window. */
export interface DesktopTabsState {
  count: number;
}
