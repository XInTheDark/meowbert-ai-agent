import { useState, type ReactNode } from "react";
import { Loader2, RotateCw } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";
import type { CanvasDocumentKind } from "@meowbert/shared/canvas-frame";
import { CanvasFrame } from "../../components/canvas/CanvasFrame";
import type { CanvasPageTarget } from "../../components/canvas/canvasPageRoutes";
import { CanvasViewportControls, type PanelViewport } from "../../components/canvas/CanvasViewportControls";
import { getCanvasStorageKey, getCanvasViewKey, getCanvasViewTitle } from "../../components/canvas/canvasViews";
import { useDocumentTitle } from "../../lib/documentTitle";
import { useCanvasPageSource } from "./useCanvasPageSource";
import "../../styles/canvas.css";
import "../../styles/mobile/canvas.css";

function useCanvasPageTarget(kind: CanvasPageTarget["kind"]): CanvasPageTarget | null {
  const params = useParams();
  const [search] = useSearchParams();
  const relativePath = search.get("path")?.trim() ?? "";
  if (!relativePath) return null;
  if (kind === "project") {
    return params.projectId && params.canvasId
      ? { kind, projectId: params.projectId, canvasId: params.canvasId, relativePath } : null;
  }
  if (kind === "public") return params.shareId ? { kind, shareId: params.shareId, relativePath } : null;
  return params.taskId ? { kind, taskId: params.taskId, relativePath } : null;
}

/** The title the link carried, or the page's file name when it carried none. */
function useCanvasPageTitle(target: CanvasPageTarget | null): string | null {
  const [search] = useSearchParams();
  const title = target ? getCanvasViewTitle({ title: search.get("title")?.trim() || null, relativePath: target.relativePath }) : null;
  useDocumentTitle(title);
  return title;
}

function CanvasPageMessage(props: { children: ReactNode }) {
  return <section className="canvas-page canvas-page-standalone"><div className="canvas-card-unavailable">{props.children}</div></section>;
}

/** One canvas page full-screen in its own tab, with the app theme and the same view controls as the panel. */
export function CanvasPage(props: { kind: CanvasPageTarget["kind"]; token: string | null }) {
  const target = useCanvasPageTarget(props.kind);
  const { src, error } = useCanvasPageSource(target, props.token);
  const [viewport, setViewport] = useState<PanelViewport>("desktop");
  const [documentFit, setDocumentFit] = useState(true);
  const [kind, setKind] = useState<CanvasDocumentKind | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const title = useCanvasPageTitle(target);

  if (!target || !title) return <CanvasPageMessage>This canvas link is incomplete.</CanvasPageMessage>;
  if (error && !src) return <CanvasPageMessage>{error}</CanvasPageMessage>;
  if (!src) return <CanvasPageMessage><Loader2 className="spin" size={16} /> Loading canvas…</CanvasPageMessage>;

  const view = { canvasId: target.kind === "project" ? target.canvasId : null, relativePath: target.relativePath };
  const isDocument = kind === "document";
  return (
    <section className="canvas-page canvas-page-standalone">
      <header className="canvas-page-header">
        <strong className="canvas-panel-title" title={target.relativePath}>{title}</strong>
        <div className="canvas-panel-actions">
          <CanvasViewportControls document={isDocument} fit={documentFit} onFit={setDocumentFit} viewport={viewport} onViewport={setViewport} />
          <button type="button" className="icon-btn" onClick={() => setReloadToken((value) => value + 1)} title="Reload" aria-label="Reload">
            <RotateCw size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className={`canvas-panel-body viewport-${isDocument ? "desktop" : viewport}`}>
        <CanvasFrame
          src={src}
          srcKey={getCanvasViewKey(view)}
          title={title}
          storageKey={getCanvasStorageKey(view, target.kind === "task" ? target.taskId : null)}
          sizing={{ mode: "fill" }}
          reloadToken={reloadToken}
          documentFit={documentFit}
          relativePath={target.relativePath}
          onDocumentKind={setKind}
        />
      </div>
    </section>
  );
}
