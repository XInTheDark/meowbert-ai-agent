import { useContext } from "react";
import { ExternalLink } from "lucide-react";
import { AppRuntimeContext, type AppRuntimeContextValue } from "../../contexts/AppRuntimeContext";
import { resolveBrowserPageUrl } from "../../desktop/browserPageUrl";

// In a browser the route opens on this origin. The desktop app is not served over http, so its
// link goes to the server's web app instead, which the desktop shell opens in the browser.
function resolveHref(route: string | null, fallbackSrc: string, runtime: AppRuntimeContextValue | null): string {
  if (!route) return fallbackSrc;
  if (typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)) return route;
  const config = runtime?.publicServerConfig;
  return resolveBrowserPageUrl({
    webBaseUrl: config?.appUrl ?? config?.publicUrl ?? runtime?.activeServerProfile?.baseUrl,
    route
  }) ?? fallbackSrc;
}

/** Opens a canvas page in its own tab, on the full-screen canvas route when the host has one. */
export function CanvasNewTabLink(props: { route: string | null; fallbackSrc: string }) {
  const runtime = useContext(AppRuntimeContext);
  return (
    <a className="icon-btn" href={resolveHref(props.route, props.fallbackSrc, runtime)} target="_blank" rel="noreferrer"
      title="Open in a new tab" aria-label="Open in a new tab">
      <ExternalLink size={14} aria-hidden="true" />
    </a>
  );
}
