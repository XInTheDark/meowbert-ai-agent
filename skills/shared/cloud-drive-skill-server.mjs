import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { browseSourceFolder, downloadSourceFileToPath, searchSourceFiles } from "./source-proxy-client.mjs";

const DEFAULT_FOLDER_DESCRIPTION = {
  search: "Folder ID to search. Leave empty for the root.",
  browse: "Folder ID to browse. Leave empty for the root."
};

/**
 * Starts the MCP server of a cloud-drive source skill: search, browse and fetch tools named after
 * `options.toolSuffix`, all served through the workspace's source proxy.
 */
export async function startCloudDriveSkillServer(options) {
  const server = new McpServer({ name: options.name, version: "1.0.0" });
  const folder = { ...DEFAULT_FOLDER_DESCRIPTION, ...options.folderDescription };

  server.tool(
    `search_${options.toolSuffix}`,
    options.search.description,
    {
      query: z.string().min(1).describe(options.search.queryDescription),
      folder_id: z.string().min(1).nullable().optional().describe(folder.search),
      limit: z.number().int().min(1).max(200).nullable().optional().describe("Maximum number of results.")
    },
    async ({ query, folder_id, limit }) => searchSourceFiles({ query, folderId: folder_id ?? null, limit: limit ?? undefined })
  );

  server.tool(
    `list_${options.toolSuffix}_folder`,
    options.browseDescription,
    {
      folder_id: z.string().min(1).nullable().optional().describe(folder.browse),
      limit: z.number().int().min(1).max(400).nullable().optional().describe("Maximum number of children to return.")
    },
    async ({ folder_id, limit }) => browseSourceFolder({ folderId: folder_id ?? null, limit: limit ?? undefined })
  );

  server.tool(
    `fetch_${options.toolSuffix}_file`,
    options.fetch.description,
    {
      item_id: z.string().min(1).describe(options.fetch.itemIdDescription),
      output_path: z.string().min(1).describe("Destination path. Relative paths resolve from the task directory.")
    },
    async ({ item_id, output_path }) => downloadSourceFileToPath({ itemId: item_id, outputPath: output_path })
  );

  await server.connect(new StdioServerTransport());
}
