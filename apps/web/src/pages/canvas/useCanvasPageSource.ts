import { useEffect, useState } from "react";
import type { CanvasPageTarget } from "../../components/canvas/canvasPageRoutes";
import { buildProjectCanvasPreviewUrl, fetchProjectCanvasPreviewTicket } from "../../lib/projectCanvases";
import { buildPublicTaskInlineFileUrl, buildTaskInlineFileUrl, fetchTaskInlineFileTicket } from "../../lib/taskInlineFiles";

// Tickets last eight hours; renew well before that so a reload in a long-open tab still loads.
const TICKET_RENEW_MS = 6 * 60 * 60 * 1000;

async function fetchSource(target: CanvasPageTarget, token: string | null): Promise<string> {
  if (target.kind === "public") {
    return buildPublicTaskInlineFileUrl(target.shareId, target.relativePath);
  }
  if (!token) {
    throw new Error("Sign in to view this canvas.");
  }
  if (target.kind === "project") {
    const { ticket } = await fetchProjectCanvasPreviewTicket(target.projectId, target.canvasId, token);
    return buildProjectCanvasPreviewUrl(target.projectId, target.canvasId, ticket, target.relativePath);
  }
  const ticket = await fetchTaskInlineFileTicket(target.taskId, token);
  return buildTaskInlineFileUrl(target.taskId, ticket, target.relativePath);
}

/** The ticketed file URL for a full-screen canvas page, renewed while the tab stays open. */
export function useCanvasPageSource(target: CanvasPageTarget | null, token: string | null): { src: string | null; error: string | null } {
  const [state, setState] = useState<{ src: string | null; error: string | null }>({ src: null, error: null });
  const targetKey = target ? JSON.stringify(target) : null;

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    const load = () => {
      fetchSource(target, token)
        .then((src) => { if (!cancelled) setState({ src, error: null }); })
        .catch((error: unknown) => {
          if (!cancelled) setState((current) => ({ src: current.src, error: error instanceof Error ? error.message : String(error) }));
        });
    };
    setState({ src: null, error: null });
    load();
    const timer = target.kind === "public" ? null : window.setInterval(load, TICKET_RENEW_MS);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
    };
    // targetKey stands in for target, which callers rebuild on every render.
  }, [targetKey, token]);

  return state;
}
