import { Menu, type BrowserWindow } from "electron";

const WORKSPACE_PATH = /^\/app(\/|$)/;

/**
 * The in-app route an app URL points to. Router links carry it in the hash (`#/app/...`); a plain
 * `href="/app/..."` link resolves against the app's own origin instead. Returns null for anything else.
 */
export function routeFromAppUrl(targetUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return null;
  }
  if (parsed.hash.startsWith("#/")) return parsed.hash.slice(1);
  if (WORKSPACE_PATH.test(parsed.pathname)) return `${parsed.pathname}${parsed.search}`;
  return null;
}

/** Offers Open in New Tab when a link to a page of the app is right-clicked. */
export function registerLinkContextMenu(
  window: BrowserWindow,
  input: { isInternalAppUrl: (url: string) => boolean; openInNewTab: (route: string) => void }
): void {
  window.webContents.on("context-menu", (_event, params) => {
    const route = params.linkURL && input.isInternalAppUrl(params.linkURL) ? routeFromAppUrl(params.linkURL) : null;
    if (!route) return;
    Menu.buildFromTemplate([{ label: "Open in New Tab", click: () => input.openInNewTab(route) }]).popup({ window });
  });
}
