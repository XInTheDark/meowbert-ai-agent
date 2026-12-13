import { startCloudDriveSkillServer } from "../shared/cloud-drive-skill-server.mjs";

await startCloudDriveSkillServer({
  name: "google-drive-source",
  toolSuffix: "google_drive",
  search: {
    description: "Search Google Drive files in a folder available to the connected workspace account, or paste a Google Drive/Docs/Sheets/Slides URL to resolve that exact item. Omit folder_id to search the root folder.",
    queryDescription: "Search query or Google Drive/Docs/Sheets/Slides URL."
  },
  browseDescription: "Browse a Google Drive folder. Omit folder_id to browse the root folder.",
  fetch: {
    description: "Download a Google Drive file to the specified path inside the task or workspace filesystem.",
    itemIdDescription: "Google Drive file ID."
  }
});
