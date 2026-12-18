import { useEffect } from "react";
import type { DesktopTabCommand } from "@meowbert/shared";
import { useLatestValueRef } from "../../hooks/useLatestValueRef";
import { acceleratorMatchesEvent } from "../desktopShortcuts";
import type { PlatformAdapter } from "../platform";
import type { DesktopTabs } from "./desktopTabsContext";

function runTabCommand(tabs: DesktopTabs, command: DesktopTabCommand): void {
  switch (command.type) {
    case "new": tabs.newTab(); return;
    case "close": if (tabs.set) tabs.closeTab(tabs.set.activeTabId); return;
    case "reopen": tabs.reopenClosedTab(); return;
    case "next": tabs.selectAdjacentTab(1); return;
    case "previous": tabs.selectAdjacentTab(-1); return;
    case "back": tabs.goBack(); return;
    case "forward": tabs.goForward(); return;
    case "open": tabs.openRoute(command.route, { background: command.background }); return;
  }
}

/** Cmd/Ctrl+1 to 8 select that tab and 9 the last one, as in browsers. */
function tabPositionForShortcut(event: KeyboardEvent): number | null {
  for (let digit = 1; digit <= 9; digit += 1) {
    if (acceleratorMatchesEvent(event, `CommandOrControl+${digit}`)) return digit === 9 ? -1 : digit - 1;
  }
  return null;
}

/** Carries out tab actions sent by the desktop menu and links, and the tab-number shortcuts. */
export function useDesktopTabCommands(tabs: DesktopTabs | null, platform: PlatformAdapter): void {
  const latest = useLatestValueRef(tabs);
  const enabled = tabs !== null;

  useEffect(() => platform.onTabCommand((command) => {
    if (latest.current) runTabCommand(latest.current, command);
  }), [latest, platform]);

  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const current = latest.current;
      if (!current?.set || current.set.tabs.length < 2) return;
      const position = tabPositionForShortcut(event);
      if (position === null) return;
      event.preventDefault();
      current.selectTabAt(position);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [enabled, latest]);
}
