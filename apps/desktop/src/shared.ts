import type {
  BridgeHandoffInfo,
  BridgeServerStatus,
  BridgeToolMode,
  ComputerToolName,
  DesktopActiveContext,
  DesktopComputerExecutorResult,
  DesktopComputerStatus,
  DesktopLocalExecutionSettings,
  DesktopLocalExecutionStatus,
  DesktopPickedFile,
  DesktopPickedHostFolder,
  DesktopShortcutPreferences,
  DesktopTabCommand,
  DesktopTabsState
} from "@meowbert/shared";

export type { BridgeHandoffInfo, BridgeServerStatus, BridgeToolMode };
export type {
  DesktopActiveContext,
  DesktopLocalExecutionSettings,
  DesktopLocalExecutionStatus,
  DesktopPickedFile,
  DesktopPickedHostFolder,
  DesktopShortcutPreferences,
  DesktopTabCommand,
  DesktopTabsState
};

export interface DesktopCapabilities {
  isDesktop: boolean;
  supportsServerProfiles: boolean;
  supportsNativeFileDialogs: boolean;
  supportsNativeDownloads: boolean;
  supportsRevealPath: boolean;
  supportsSecureAuthStorage: boolean;
  supportsGlobalShortcuts: boolean;
  supportsComputerUse: boolean;
}

export interface DesktopServerProfile {
  id: string;
  label: string;
  baseUrl: string;
  mode: "remote" | "local";
}

export interface DesktopServerProfilesState {
  profiles: DesktopServerProfile[];
  activeProfileId: string | null;
}

export interface DesktopBootstrapData {
  token: string | null;
  serverProfilesState: DesktopServerProfilesState;
  shortcutPreferences: DesktopShortcutPreferences;
  activeContext: DesktopActiveContext;
  localExecutionSettings: DesktopLocalExecutionSettings;
}

export interface DesktopNotificationInput {
  title: string;
  body?: string;
  tag?: string;
  route?: string;
}

export interface DesktopDownloadInput {
  url: string;
  token?: string | null;
  suggestedFilename?: string;
}

export interface DesktopDownloadResult {
  canceled: boolean;
  filePath: string | null;
}

export interface DesktopNavigationState {
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
}

export type DesktopRevealPathInput =
  | {
      absolutePath: string;
    }
  | {
      rootPath: string;
      relativePath?: string | null;
    };

export interface DesktopComputerActionInput {
  toolName: ComputerToolName;
  args: Record<string, unknown>;
  taskId?: string | null;
  requestId?: string | null;
}

export type DesktopComputerActionResult = DesktopComputerExecutorResult;

export type {
  DesktopComputerStatus
};
