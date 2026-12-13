// The files and folders a source browser lists, as the API returns them.

export interface SourceFileEntry {
  id: string;
  name: string;
  displayPath?: string | null;
  kind: "file" | "folder";
  mimeType: string | null;
  sizeBytes: number | null;
  modifiedAt: string | null;
  parentId: string | null;
}

export interface SourceFolderInfo {
  id: string | null;
  name: string;
  parentId: string | null;
}
