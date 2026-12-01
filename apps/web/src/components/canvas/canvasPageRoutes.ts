import type { CanvasView } from "./canvasViews";

// App routes that show one canvas page full-screen, with the app's theme and view controls around it.
// "Open in a new tab" links here rather than to the raw file, which has no host to style or fit it.

export type CanvasPageTarget =
  | { kind: "task"; taskId: string; relativePath: string }
  | { kind: "project"; projectId: string; canvasId: string; relativePath: string }
  | { kind: "public"; shareId: string; relativePath: string };

function withPath(route: string, relativePath: string): string {
  return `${route}?path=${encodeURIComponent(relativePath)}`;
}

export function buildCanvasPageRoute(target: CanvasPageTarget): string {
  if (target.kind === "project") {
    return withPath(`/canvas/projects/${encodeURIComponent(target.projectId)}/canvases/${encodeURIComponent(target.canvasId)}`, target.relativePath);
  }
  if (target.kind === "public") {
    return withPath(`/share/tasks/${encodeURIComponent(target.shareId)}/canvas`, target.relativePath);
  }
  return withPath(`/canvas/tasks/${encodeURIComponent(target.taskId)}`, target.relativePath);
}

/** The page route for a view inside a task: project canvases by canvas, other pages by task file. */
export function buildTaskCanvasPageRoute(view: CanvasView, taskId: string | null, projectId: string | null): string | null {
  if (view.canvasId) {
    return projectId ? buildCanvasPageRoute({ kind: "project", projectId, canvasId: view.canvasId, relativePath: view.relativePath }) : null;
  }
  return taskId ? buildCanvasPageRoute({ kind: "task", taskId, relativePath: view.relativePath }) : null;
}
