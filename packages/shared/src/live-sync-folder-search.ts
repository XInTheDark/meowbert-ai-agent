export const LIVE_SYNC_FOLDER_SEARCH_FILE_TYPES = [
  "folder", "document", "spreadsheet", "presentation", "form", "drawing", "pdf", "image", "video", "audio", "text"
] as const;
export const LIVE_SYNC_FOLDER_SEARCH_MATCHES = ["full_text", "name", "exact_name"] as const;
export const LIVE_SYNC_FOLDER_SEARCH_ORDERS = ["relevance", "modified_desc", "modified_asc", "created_desc", "name"] as const;
export const LIVE_SYNC_FOLDER_SEARCH_MAX_LIMIT = 100;
export const LIVE_SYNC_FOLDER_SEARCH_MAX_DEPTH = 100;
// How long one search may take. A longer time lets the search walk a larger folder tree.
export const LIVE_SYNC_FOLDER_SEARCH_MIN_TIMEOUT_SECONDS = 5;
export const LIVE_SYNC_FOLDER_SEARCH_DEFAULT_TIMEOUT_SECONDS = 30;
export const LIVE_SYNC_FOLDER_SEARCH_MAX_TIMEOUT_SECONDS = 120;
// "link" searches a linked Google Drive folder; "storage" searches the workspace's own files
// when they are kept on Google Drive.
export const LIVE_SYNC_FOLDER_SEARCH_SCOPES = ["link", "storage"] as const;
export type LiveSyncFolderSearchScope = typeof LIVE_SYNC_FOLDER_SEARCH_SCOPES[number];

export type LiveSyncFolderSearchFileType = typeof LIVE_SYNC_FOLDER_SEARCH_FILE_TYPES[number];
export type LiveSyncFolderSearchMatch = typeof LIVE_SYNC_FOLDER_SEARCH_MATCHES[number];
export type LiveSyncFolderSearchOrder = typeof LIVE_SYNC_FOLDER_SEARCH_ORDERS[number];
