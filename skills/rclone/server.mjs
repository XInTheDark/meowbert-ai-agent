import { startCloudDriveSkillServer } from "../shared/cloud-drive-skill-server.mjs";

await startCloudDriveSkillServer({
  name: "rclone-source",
  toolSuffix: "rclone",
  search: {
    description: "Search the configured rclone remote by name or path. Omit folder_id to search from the configured base directory.",
    queryDescription: "Search query."
  },
  folderDescription: {
    search: "Folder path relative to the configured base directory. Leave empty for the base directory.",
    browse: "Folder path relative to the configured base directory. Leave empty for the base directory."
  },
  browseDescription: "Browse a folder in the configured rclone remote. Omit folder_id to browse the configured base directory.",
  fetch: {
    description: "Download an rclone remote file to the specified path inside the task or workspace filesystem.",
    itemIdDescription: "File path relative to the configured base directory."
  }
});
