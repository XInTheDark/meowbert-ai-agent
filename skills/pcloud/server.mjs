import { startCloudDriveSkillServer } from "../shared/cloud-drive-skill-server.mjs";

await startCloudDriveSkillServer({
  name: "pcloud-source",
  toolSuffix: "pcloud",
  search: {
    description: "Search pCloud files and folders by name or path. Omit folder_id to search from the root folder.",
    queryDescription: "Search query."
  },
  browseDescription: "Browse a pCloud folder. Omit folder_id to browse the root folder.",
  fetch: {
    description: "Download a pCloud file to the specified path inside the task or workspace filesystem.",
    itemIdDescription: "pCloud file ID, such as f123."
  }
});
