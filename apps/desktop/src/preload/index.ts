import { contextBridge, ipcRenderer } from "electron";
import type {
  BridgeHandoffInfo,
  BridgeServerStatus,
  BridgeToolMode,
  DesktopActiveContext,
  DesktopComputerActionInput,
  DesktopComputerActionResult,
  DesktopBootstrapData,
  DesktopCapabilities,
  DesktopDownloadInput,
  DesktopDownloadResult,
  DesktopLocalExecutionSettings,
  DesktopLocalExecutionStatus,
  DesktopNavigationState,
  DesktopNotificationInput,
  DesktopPickedFile,
  DesktopPickedHostFolder,
  DesktopRevealPathInput,
  DesktopComputerStatus,
  DesktopServerProfilesState,
  DesktopShortcutPreferences,
  DesktopTabCommand,
  DesktopTabsState
} from "../shared";

const capabilities = ipcRenderer.sendSync("desktop:get-capabilities") as DesktopCapabilities;

contextBridge.exposeInMainWorld("meowbertDesktop", {
  capabilities,
  workspaceFiles: (input: import("@meowbert/shared").WorkspaceFilesRequest) => ipcRenderer.invoke("desktop:workspace-files", input),
  createDeviceWorkspace: (name: string, workspaceType?: import("@meowbert/shared").WorkspaceType) =>
    ipcRenderer.invoke("desktop:create-device-workspace", name, workspaceType),
  relinkDeviceWorkspace: (workspaceId: string) => ipcRenderer.invoke("desktop:relink-device-workspace", workspaceId),
  getBootstrapData: (): Promise<DesktopBootstrapData> => ipcRenderer.invoke("desktop:get-bootstrap-data"),
  saveAuthToken: (token: string | null): Promise<void> => ipcRenderer.invoke("desktop:save-auth-token", token),
  saveLocalExecutionSettings: (settings: DesktopLocalExecutionSettings): Promise<DesktopLocalExecutionSettings> =>
    ipcRenderer.invoke("desktop:save-local-execution-settings", settings),
  pickLocalExecutionStorageRoot: (): Promise<string | null> => ipcRenderer.invoke("desktop:pick-local-execution-storage-root"),
  getLocalExecutionStatus: (): Promise<DesktopLocalExecutionStatus> => ipcRenderer.invoke("desktop:get-local-execution-status"),
  retryLocalExecution: (): Promise<DesktopLocalExecutionStatus> => ipcRenderer.invoke("desktop:retry-local-execution"),
  checkSandboxUpdates: (): Promise<DesktopLocalExecutionStatus> => ipcRenderer.invoke("desktop:check-sandbox-updates"),
  onLocalExecutionStatusChanged: (callback: (status: DesktopLocalExecutionStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: DesktopLocalExecutionStatus) => callback(status);
    ipcRenderer.on("desktop:local-execution-status-changed", listener);
    return () => { ipcRenderer.removeListener("desktop:local-execution-status-changed", listener); };
  },
  getBridgeStatus: (): Promise<BridgeServerStatus> => ipcRenderer.invoke("desktop:get-bridge-status"),
  regenerateBridgeToken: (): Promise<BridgeServerStatus> => ipcRenderer.invoke("desktop:regenerate-bridge-token"),
  setBridgeToolMode: (toolMode: BridgeToolMode): Promise<BridgeServerStatus> =>
    ipcRenderer.invoke("desktop:set-bridge-tool-mode", toolMode),
  listBridgeSessions: (): Promise<BridgeHandoffInfo[]> => ipcRenderer.invoke("desktop:list-bridge-sessions"),
  getTaskBridgeHandoff: (taskId: string): Promise<BridgeHandoffInfo | null> =>
    ipcRenderer.invoke("desktop:get-task-bridge-handoff", taskId),
  parkBridgeRun: (runId: string): Promise<boolean> => ipcRenderer.invoke("desktop:park-bridge-run", runId),
  onBridgeSessionsChanged: (callback: (sessions: BridgeHandoffInfo[]) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, sessions: BridgeHandoffInfo[]) => callback(sessions);
    ipcRenderer.on("desktop:bridge-sessions-changed", listener);
    return () => { ipcRenderer.removeListener("desktop:bridge-sessions-changed", listener); };
  },
  saveServerProfilesState: (state: DesktopServerProfilesState): Promise<DesktopServerProfilesState> =>
    ipcRenderer.invoke("desktop:save-server-profiles-state", state),
  saveShortcutPreferences: (state: DesktopShortcutPreferences): Promise<DesktopShortcutPreferences> =>
    ipcRenderer.invoke("desktop:save-shortcut-preferences", state),
  saveActiveContext: (state: DesktopActiveContext): Promise<DesktopActiveContext> =>
    ipcRenderer.invoke("desktop:save-active-context", state),
  getNotificationPermission: (): Promise<NotificationPermission | "unsupported"> =>
    ipcRenderer.invoke("desktop:get-notification-permission"),
  requestNotificationPermission: (): Promise<NotificationPermission | "unsupported"> =>
    ipcRenderer.invoke("desktop:request-notification-permission"),
  getComputerStatus: (): Promise<DesktopComputerStatus> => ipcRenderer.invoke("desktop:get-computer-status"),
  requestAccessibilityPermission: (): Promise<DesktopComputerStatus> =>
    ipcRenderer.invoke("desktop:request-accessibility-permission"),
  openScreenRecordingSettings: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("desktop:open-screen-recording-settings"),
  performComputerAction: (input: DesktopComputerActionInput): Promise<DesktopComputerActionResult> =>
    ipcRenderer.invoke("desktop:perform-computer-action", input),
  showNotification: (input: DesktopNotificationInput): Promise<void> =>
    ipcRenderer.invoke("desktop:show-notification", input),
  pickFiles: (): Promise<DesktopPickedFile[]> => ipcRenderer.invoke("desktop:pick-files"),
  pickHostFolder: (): Promise<DesktopPickedHostFolder | null> => ipcRenderer.invoke("desktop:pick-host-folder"),
  saveUrlToFile: (input: DesktopDownloadInput): Promise<DesktopDownloadResult> =>
    ipcRenderer.invoke("desktop:save-url-to-file", input),
  revealPath: (input: DesktopRevealPathInput): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("desktop:reveal-path", input),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("desktop:open-external", url),
  cancelTask: (taskId: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("desktop:cancel-task", taskId),
  getNavigationState: (): Promise<DesktopNavigationState> => ipcRenderer.invoke("desktop:get-navigation-state"),
  windowGoBack: (): Promise<void> => ipcRenderer.invoke("desktop:window-go-back"),
  windowGoForward: (): Promise<void> => ipcRenderer.invoke("desktop:window-go-forward"),
  windowReload: (): Promise<void> => ipcRenderer.invoke("desktop:window-reload"),
  showQuickAgent: (): Promise<void> => ipcRenderer.invoke("desktop:show-quick-agent"),
  closeQuickAgent: (): Promise<void> => ipcRenderer.invoke("desktop:close-quick-agent"),
  focusMainWindow: (route?: string): Promise<void> => ipcRenderer.invoke("desktop:focus-main-window", route),
  onNavigateRequested: (callback: (route: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, route: string) => callback(route);
    ipcRenderer.on("desktop:navigate", listener);
    return () => {
      ipcRenderer.removeListener("desktop:navigate", listener);
    };
  },
  onOpenInBrowserRequested: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:open-in-browser-requested", listener);
    return () => {
      ipcRenderer.removeListener("desktop:open-in-browser-requested", listener);
    };
  },
  onNavigationStateChanged: (callback: (state: DesktopNavigationState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: DesktopNavigationState) => callback(state);
    ipcRenderer.on("desktop:navigation-state-changed", listener);
    return () => {
      ipcRenderer.removeListener("desktop:navigation-state-changed", listener);
    };
  },
  onQuickAgentActivated: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:quick-agent-activated", listener);
    return () => {
      ipcRenderer.removeListener("desktop:quick-agent-activated", listener);
    };
  },
  onTabCommand: (callback: (command: DesktopTabCommand) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, command: DesktopTabCommand) => callback(command);
    ipcRenderer.on("desktop:tab-command", listener);
    return () => {
      ipcRenderer.removeListener("desktop:tab-command", listener);
    };
  },
  reportTabsState: (state: DesktopTabsState): void => ipcRenderer.send("desktop:tabs-state", state)
});
