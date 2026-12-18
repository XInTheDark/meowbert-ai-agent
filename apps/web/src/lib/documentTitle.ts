import { useContext, useEffect } from "react";
import { TabScopeContext } from "../desktop/tabs/desktopTabsContext";

const APP_TITLE = "Meowbert AI";

function normalizeTitlePart(part: string | null | undefined): string | null {
  if (typeof part !== "string") {
    return null;
  }

  const trimmed = part.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildDocumentTitle(...parts: Array<string | null | undefined>): string {
  const normalized = parts
    .map(normalizeTitlePart)
    .filter((part): part is string => part !== null);

  return normalized.length > 0 ? `${normalized.join(" - ")} - ${APP_TITLE}` : APP_TITLE;
}

/**
 * Names the window after the page, most specific part first. With no parts it leaves the title to
 * the page on screen. Inside a desktop tab, the first part also names the tab.
 */
export function useDocumentTitle(...parts: Array<string | null | undefined>): void {
  // Depend on the joined title: callers pass a varying number of parts, and a dependency
  // array that changes length between renders is invalid in React.
  const title = parts.length > 0 ? buildDocumentTitle(...parts) : null;
  const pageTitle = normalizeTitlePart(parts[0]);
  const tabScope = useContext(TabScopeContext);
  useEffect(() => {
    if (typeof document === "undefined" || title === null) {
      return;
    }

    document.title = title;
  }, [title]);
  useEffect(() => {
    if (tabScope && pageTitle) tabScope.reportTitle(pageTitle);
  }, [pageTitle, tabScope]);
}
