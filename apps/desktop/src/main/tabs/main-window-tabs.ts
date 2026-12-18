import type { BaseWindow, BrowserWindow, MenuItemConstructorOptions, WebContents } from "electron";
import type { DesktopTabCommand, DesktopTabsState } from "@meowbert/shared";

export const TAB_COMMAND_CHANNEL = "desktop:tab-command";
export const TABS_STATE_CHANNEL = "desktop:tabs-state";

/** Tab actions for the main window's page, which owns the tabs. */
export interface MainWindowTabs {
  send: (command: DesktopTabCommand) => void;
  /** Records the tab count the main window's page reported; reports from other windows are ignored. */
  report: (sender: WebContents, state: DesktopTabsState) => void;
  /** Forgets the reported count, for when the page reloads or the window closes. */
  forget: () => void;
  /** Closes the selected tab while the main window has more than one, otherwise the window. */
  closeTabOrWindow: (window: BaseWindow | undefined) => void;
}

export function createMainWindowTabs(getMainWindow: () => BrowserWindow | null): MainWindowTabs {
  let reportedCount = 0;
  const liveMainWindow = (): BrowserWindow | null => {
    const window = getMainWindow();
    return window && !window.isDestroyed() ? window : null;
  };

  return {
    send(command) {
      liveMainWindow()?.webContents.send(TAB_COMMAND_CHANNEL, command);
    },
    report(sender, state) {
      if (sender !== liveMainWindow()?.webContents) return;
      reportedCount = Number.isInteger(state?.count) ? Math.max(0, state.count) : 0;
    },
    forget() {
      reportedCount = 0;
    },
    closeTabOrWindow(window) {
      const mainWindow = liveMainWindow();
      if (mainWindow && window === mainWindow && reportedCount > 1) {
        mainWindow.webContents.send(TAB_COMMAND_CHANNEL, { type: "close" } satisfies DesktopTabCommand);
        return;
      }
      window?.close();
    }
  };
}

/** The File and Window menu items for tabs. */
export function tabMenuItems(tabs: MainWindowTabs, focusMainWindow: () => void): {
  open: MenuItemConstructorOptions[];
  close: MenuItemConstructorOptions[];
  switching: MenuItemConstructorOptions[];
} {
  const sendToFocusedMainWindow = (command: DesktopTabCommand) => {
    focusMainWindow();
    tabs.send(command);
  };
  return {
    open: [
      { label: "New Tab", accelerator: "CommandOrControl+T", click: () => sendToFocusedMainWindow({ type: "new" }) },
      { label: "Reopen Closed Tab", accelerator: "CommandOrControl+Shift+T", click: () => sendToFocusedMainWindow({ type: "reopen" }) }
    ],
    close: [
      { label: "Close Tab", accelerator: "CommandOrControl+W", click: (_item, window) => tabs.closeTabOrWindow(window) },
      { label: "Close Window", accelerator: "CommandOrControl+Shift+W", role: "close" }
    ],
    switching: [
      { label: "Show Previous Tab", accelerator: "Control+Shift+Tab", click: () => tabs.send({ type: "previous" }) },
      { label: "Show Next Tab", accelerator: "Control+Tab", click: () => tabs.send({ type: "next" }) }
    ]
  };
}
