import { startCloudDriveSkillServer } from "../shared/cloud-drive-skill-server.mjs";

await startCloudDriveSkillServer({
  name: "onedrive-source",
  toolSuffix: "onedrive",
  search: {
    description: "Search OneDrive files in a folder available to the connected workspace account. Omit folder_id to search the root folder.",
    queryDescription: "Search query for OneDrive."
  },
  browseDescription: "Browse a OneDrive folder. Omit folder_id to browse the root folder.",
  fetch: {
    description: "Download a OneDrive file to the specified path inside the task or workspace filesystem.",
    itemIdDescription: "OneDrive item ID."
  }
});
