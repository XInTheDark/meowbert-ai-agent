import type { WorkspaceSourceSummary } from "../../sources/sourceTypes";

export type SourceLookupMode = "search" | "path";
type SourceProvider = WorkspaceSourceSummary["provider"];

export function isSourcePathOnly(provider: SourceProvider): boolean {
  return provider === "rclone";
}

export function defaultSourceLookupMode(source: WorkspaceSourceSummary | null): SourceLookupMode {
  return source && isSourcePathOnly(source.provider) ? "path" : "search";
}

export function getSourceLookupPlaceholder(provider: SourceProvider, lookupMode: SourceLookupMode): string {
  if (lookupMode === "path") {
    if (provider === "google-drive") {
      return "Paste link or enter path";
    }
    return "Enter file or folder path";
  }

  if (provider === "rclone") {
    return "Enter file or folder path";
  }
  return "Search current folder";
}

export function getSourceLookupAriaLabel(provider: SourceProvider, lookupMode: SourceLookupMode): string {
  if (lookupMode === "path") {
    if (provider === "google-drive") {
      return "Look up a Google Drive link or file path";
    }
    return "Look up a source file or folder path";
  }

  if (provider === "rclone") {
    return "Look up an rclone file or folder path";
  }
  return "Search current source folder";
}

export function getSourceLookupModeTitle(provider: SourceProvider, lookupMode: SourceLookupMode): string {
  if (isSourcePathOnly(provider)) {
    return "rclone supports path lookup only";
  }
  return lookupMode === "search" ? "Search mode. Click to switch to path mode." : "Path mode. Click to switch to search mode.";
}
