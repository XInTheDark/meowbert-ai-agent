// Memory history and Memory files as the web app sees them. No server code here.

export type MemoryHistorySource = "task" | "user" | "refresh" | "restore" | "outside";

export interface MemoryHistoryStep {
  id: string;
  // The step before this one. The first step has none, so there is nothing to restore to.
  parentId: string | null;
  at: string;
  source: MemoryHistorySource;
  title: string;
  taskId: string | null;
  projectId: string | null;
  userId: string | null;
  userName?: string | null;
  files: number;
  records: number;
}

export interface MemoryDiffLine {
  kind: "hunk" | "context" | "add" | "del";
  text: string;
}

export interface MemoryFileChange {
  // Relative to the .memory folder.
  path: string;
  status: "added" | "removed" | "edited";
  binary: boolean;
  lines: MemoryDiffLine[];
  truncated: boolean;
}

export interface MemoryRecordSnapshot {
  value: string;
  pinned: boolean;
  source: string;
  link: string | null;
}

export interface MemoryRecordChange {
  scope: "workspace" | "project";
  projectId: string | null;
  key: string;
  before: MemoryRecordSnapshot | null;
  after: MemoryRecordSnapshot | null;
}

export interface MemoryHistoryStepDetail {
  step: MemoryHistoryStep;
  files: MemoryFileChange[];
  records: MemoryRecordChange[];
}

export interface MemoryRestoreFile {
  path: string;
  action: "revert" | "add_back" | "remove";
}

export interface MemoryRestorePlan {
  files: MemoryRestoreFile[];
  // before is the record now, after what restoring sets it to.
  records: MemoryRecordChange[];
  // Files history can't restore because they were too large to save.
  skipped: string[];
  runningTasks: number;
}

export interface MemoryFileEntry {
  // Relative to the scope's folder: .memory, or a Project's folder in it.
  path: string;
  size: number;
  modifiedAt: string;
  lastChange?: Pick<MemoryHistoryStep, "at" | "source" | "title" | "taskId" | "projectId" | "userId" | "userName"> | null;
}

export interface MemoryFileContent {
  path: string;
  content: string;
  // Sent back when saving, so an edit never overwrites a newer version.
  hash: string;
  modifiedAt: string;
}
