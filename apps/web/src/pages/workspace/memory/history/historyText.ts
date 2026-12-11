import type { MemoryRecordChange, MemoryRestoreFile } from "@meowbert/shared/memory-history-types";

// Paths in history are relative to .memory; show them from the scope being viewed.
export function displayPath(path: string, projectId: string | null, projectNames: Map<string, string>): string {
  const [parent, id, ...rest] = path.split("/");
  if (parent !== "projects" || !id || rest.length === 0) return path;
  if (projectId === id) return rest.join("/");
  return `${projectNames.get(id) ?? "Deleted Project"}/${rest.join("/")}`;
}

export function recordChangeKind(change: MemoryRecordChange): "added" | "removed" | "changed" {
  if (!change.before) return "added";
  return change.after ? "changed" : "removed";
}

export const restoreFileText: Record<MemoryRestoreFile["action"], string> = {
  revert: "Restored to its earlier text",
  add_back: "Added back",
  remove: "Removed, it was added after this point"
};

// before is the record now, after what restoring sets it to.
export function restoreRecordText(change: MemoryRecordChange): string {
  const { before, after } = change;
  if (!after) return "Removed, it was added after this point";
  if (!before) return `Added back: “${after.value}”`;
  if (before.value !== after.value) return `Set back to “${after.value}”`;
  if (before.pinned !== after.pinned) return after.pinned ? "Pinned again" : "Unpinned again";
  return "Link restored";
}
