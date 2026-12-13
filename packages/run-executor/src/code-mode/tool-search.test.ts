import { describe, expect, it } from "vitest";
import type { FunctionTool } from "openai/resources/responses/responses";
import { searchTools } from "./tool-search.js";

function tool(name: string, description: string, properties: Record<string, unknown> = {}): FunctionTool {
  return {
    type: "function",
    name,
    description,
    strict: true,
    parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false }
  };
}

const runShell = tool("run_shell", "Run a command in a fresh task-local shell.");
const upload = tool("google_workspace__upload_file", "Upload a local file to Google Drive.\nLarge files upload in chunks.", {
  path: { type: "string", description: "File to upload." },
  folder_id: { type: ["string", "null"] }
});
const driveSearch = tool("google_workspace__search_files", "Search Drive for files by name.");
const liveSync = tool("list_live_sync_files", "List files synced from the user's computer. Paths are task-relative.");
const tools = [runShell, upload, driveSearch, liveSync];
const none = { group: null, query: null, names: null, full_docs: null };

describe("searchTools", () => {
  it("lists the groups of cold tools with tool names when given nothing", () => {
    expect(searchTools(tools, none)).toEqual({
      groups: [
        { group: "google_workspace", tools: 2, tool_names: ["google_workspace__upload_file", "google_workspace__search_files"] },
        { group: "live_sync", tools: 1, tool_names: ["list_live_sync_files"] }
      ]
    });
  });

  it("lists a group by summary, accepting the skill id spelling", () => {
    expect(searchTools(tools, { ...none, group: "google-workspace" })).toEqual({
      tools: [
        { name: "google_workspace__upload_file", summary: "Upload a local file to Google Drive." },
        { name: "google_workspace__search_files", summary: "Search Drive for files by name." }
      ]
    });
  });

  it("documents exact names in full by default, strips tools. prefix, and suggests close matches for missing names", () => {
    expect(searchTools(tools, { ...none, names: ["tools.google_workspace__upload_file", "upload_file"] })).toEqual({
      tools: [{
        name: "google_workspace__upload_file",
        documentation: [
          "// Upload a local file to Google Drive.",
          "// Large files upload in chunks.",
          "tools.google_workspace__upload_file(args: {",
          "  path: string; // File to upload.",
          "  folder_id?: string | null;",
          "}): Promise<any>"
        ].join("\n")
      }],
      not_found: ["upload_file"],
      suggestions: ["google_workspace__upload_file"],
      note: expect.stringContaining("enable_skill")
    });
  });

  it("matches inflected keywords, prefixes, and group names in queries", () => {
    const canvas = tool("show_canvas", "Display an HTML canvas to the user.");
    const queryTasks = tool("query_tasks", "List or filter tasks in this project.");
    const expanded = [...tools, canvas, queryTasks];

    expect(searchTools(expanded, { ...none, query: "canvases" })).toMatchObject({
      tools: [{ name: "show_canvas" }]
    });
    expect(searchTools(expanded, { ...none, query: "uploading" })).toMatchObject({
      tools: [{ name: "google_workspace__upload_file" }]
    });
    const historyResult = searchTools(expanded, { ...none, query: "task_history" });
    expect("tools" in historyResult && historyResult.tools[0]?.name).toBe("query_tasks");
  });

  it("includes the available groups when a query matches nothing", () => {
    expect(searchTools(tools, { ...none, query: "nonexistentxyz" })).toEqual({
      tools: [],
      groups: ["google_workspace", "live_sync"]
    });
  });

  describe("with skills and tool groups that are not loaded", () => {
    const typst = { id: "typst", name: "Typst", description: "Create PDF-only reports and handouts." };
    const scheduling = { id: "task-scheduling", name: "Task scheduling", description: "Create recurring tasks or reminders." };
    // google-workspace is loaded: its tools are among the ones exec can call.
    const loadable = [typst, scheduling, { id: "google-workspace", name: "Google Workspace", description: "Edit Google files." }];
    const notLoaded = (entries: Array<{ id: string; description: string }>) => ({
      not_loaded: entries.map(({ id, description }) => ({ id, description })),
      note: expect.stringContaining("enable_skill")
    });

    it("lists them beside the groups, leaving out what is already loaded", () => {
      expect(searchTools(tools, none, loadable)).toMatchObject({
        groups: [{ group: "google_workspace" }, { group: "live_sync" }],
        ...notLoaded([typst, scheduling])
      });
    });

    it("answers a lookup of one by saying it must be loaded first", () => {
      expect(searchTools(tools, { ...none, group: "task_scheduling" }, loadable)).toEqual({ tools: [], ...notLoaded([scheduling]) });
    });

    it("matches them by query alongside the loaded tools", () => {
      expect(searchTools(tools, { ...none, query: "pdf reports" }, loadable)).toEqual({
        tools: [],
        groups: ["google_workspace", "live_sync"],
        ...notLoaded([typst])
      });
      expect(searchTools(tools, { ...none, query: "upload files" }, loadable)).not.toHaveProperty("not_loaded");
    });
  });

  it("marks non-required non-nullable parameters optional in rendered docs", () => {
    const mcpTool: FunctionTool = {
      type: "function",
      name: "demo__list_items",
      description: "List items.",
      strict: false,
      parameters: {
        type: "object",
        properties: {
          folder: { type: "string" },
          limit: { type: "integer" }
        },
        required: ["folder"],
        additionalProperties: false
      }
    };

    const result = searchTools([mcpTool], { ...none, names: ["demo__list_items"] });
    expect(result).toEqual({
      tools: [{
        name: "demo__list_items",
        documentation: [
          "// List items.",
          "tools.demo__list_items(args: {",
          "  folder: string;",
          "  limit?: number;",
          "}): Promise<any>"
        ].join("\n")
      }]
    });
  });

  it("returns summaries or full docs for a query as asked", () => {
    const summaries = searchTools(tools, { ...none, query: "upload files" });
    const docs = searchTools(tools, { ...none, query: "shell", full_docs: true });

    expect(summaries).toEqual({
      tools: [
        { name: "google_workspace__upload_file", summary: "Upload a local file to Google Drive." },
        { name: "google_workspace__search_files", summary: "Search Drive for files by name." },
        { name: "list_live_sync_files", summary: "List files synced from the user's computer." }
      ]
    });
    expect(docs).toEqual({ tools: [{ name: "run_shell", documentation: expect.stringContaining("tools.run_shell(args:") }] });
  });

  it("returns every match within a group but caps a search across groups", () => {
    const many = Array.from({ length: 30 }, (_, index) => tool(`big_skill__report_${index}`, "Build a report."));

    expect(searchTools(many, { ...none, group: "big_skill", query: "report" })).toMatchObject({ tools: { length: 30 } });
    expect(searchTools(many, { ...none, query: "report" })).toMatchObject({ tools: { length: 20 } });
  });

  it("names the groups when asked for an unknown one", () => {
    expect(searchTools(tools, { ...none, group: "gmail" })).toEqual({ error: "Unknown group: gmail", groups: ["google_workspace", "live_sync"] });
  });
});
