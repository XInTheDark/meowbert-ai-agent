// API shapes of a project's canvases and file cleanup suggestions.

export type ProjectCanvasIntent = "create" | "update" | "view";

export interface ProjectCanvasSummary {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  slug: string;
  rootPath: string;
  entryPath: string;
  lastTaskId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnvironmentCleanupSuggestion {
  relativePath: string;
  taskId: string | null;
  taskTitle: string | null;
  taskStatus: string | null;
  sizeBytes: number;
  modifiedAt: string | null;
  ageDays: number;
  heuristicScore: number;
}
