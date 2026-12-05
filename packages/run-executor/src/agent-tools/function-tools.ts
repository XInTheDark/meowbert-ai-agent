import { PROJECT_MASTER_FUNCTION_TOOLS } from "./project-master.js";
import { PROJECT_MAP_FUNCTION_TOOLS } from "./project-map.js";
import { SUBAGENT_FUNCTION_TOOLS } from "./subagents.js";
import { READ_TASK_EVIDENCE_TOOL } from "./memory-evidence.js";
import { MEMORY_RECORD_TOOLS } from "./memory-records.js";
import type { CustomTool, FunctionTool, Tool } from "openai/resources/responses/responses";
import {
  LIVE_SYNC_FOLDER_SEARCH_FILE_TYPES,
  LIVE_SYNC_FOLDER_SEARCH_MATCHES,
  LIVE_SYNC_FOLDER_SEARCH_MAX_DEPTH,
  LIVE_SYNC_FOLDER_SEARCH_MAX_LIMIT,
  LIVE_SYNC_FOLDER_SEARCH_ORDERS
} from "@meowbert/shared/live-sync-folder-search";
import { LIVE_SYNC_FILE_VERSIONS_DEFAULT_LIMIT, LIVE_SYNC_FILE_VERSIONS_MAX_LIMIT } from "@meowbert/shared/live-sync-file-versions";
import { applyPatchCustomToolDefinition } from "../agent/apply-patch.js";
import {
  SEARCH_WEB_TOOL_NAME,
  APPLY_PATCH_TOOL_NAME,
  CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME,
  CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME,
  GET_CONTEXT_REMAINING_TOOL_NAME,
  CREATE_PROJECT_CANVAS_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  CREATE_SUBTASK_TOOL_NAME,
  EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME,
  HARNESS_SETTINGS_TOOL_NAME,
  ENABLE_SKILL_TOOL_NAME,
  FINAL_RESPONSE_TOOL_NAME,
  SEND_MESSAGE_TOOL_NAME,
  MARK_ARTIFACT_TOOL_NAME,
  NEW_CONTEXT_TOOL_NAME,
  CONTEXT_REPLACE_CALLS_TOOL_NAME,
  HISTORY_READ_ITEM_TOOL_NAME,
  HISTORY_SEARCH_TOOL_NAME,
  NOTES_APPEND_TO_FILE_TOOL_NAME,
  NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
  NOTES_READ_FILE_TOOL_NAME,
  NOTES_SEARCH_CONTENTS_TOOL_NAME,
  NOTES_WRITE_FILE_TOOL_NAME,
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  INIT_SANDBOX_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  LIST_SKILLS_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  INDEX_SAVE_TOOL_NAME,
  PULL_LIVE_SYNC_FILE_TOOL_NAME,
  PUSH_LIVE_SYNC_FILE_TOOL_NAME,
  SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  REQUEST_CLARIFICATION_TOOL_NAME,
  REFRESH_GH_TOKEN_TOOL_NAME,
  RUN_SHELL_MAX_TIMEOUT_SECONDS,
  RUN_SHELL_DEFAULT_OUTPUT_LIMIT_START_CHARS,
  RUN_SHELL_DEFAULT_OUTPUT_LIMIT_END_CHARS,
  RUN_SHELL_MIN_TIMEOUT_SECONDS,
  RUN_SHELL_TOOL_NAME,
  SHELL_SESSION_TOOL_NAME,
  SCHEDULE_TASK_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  START_LONG_HORIZON_TASK_TOOL_NAME,
  START_SUBTASK_TOOL_NAME,
  STOP_TASK_TOOL_NAME,
  SUBMIT_RESPONSE_TOOL_NAME,
  SUBMIT_REVIEW_TOOL_NAME,
  TASK_TITLE_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_DEFAULT_PAGE_END,
  VIEW_PDF_DEFAULT_PAGE_START,
  VIEW_PDF_FILE_TOOL_NAME,
  VIEW_PDF_MAX_PAGE_WINDOW,
  VIEW_TASK_HISTORY_TOOL_NAME,
  WAIT_TOOL_NAME
} from "./shared.js";
import {
  taskHistoryScopeValues,
  taskHistorySortByValues,
  taskHistorySortDirValues,
  taskHistoryStatusValues,
  taskHistoryTaskTypeValues
} from "./argument-schemas.js";

export const INIT_SANDBOX_TOOL: FunctionTool = {
  type: "function",
  name: INIT_SANDBOX_TOOL_NAME,
  description:
    "Initialize the task sandbox and enable the full Meowbert toolset. Call this when the request needs project files, uploaded non-image attachments, shell commands, code edits, external tools, or persistent workspace context.",
  strict: true,
  parameters: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false
  }
};

function normalizeRunShellTimeoutMaxSeconds(maxTimeoutSeconds: number): number {
  if (!Number.isFinite(maxTimeoutSeconds)) {
    return RUN_SHELL_MAX_TIMEOUT_SECONDS;
  }

  const floored = Math.floor(maxTimeoutSeconds);
  return Math.min(RUN_SHELL_MAX_TIMEOUT_SECONDS, Math.max(RUN_SHELL_MIN_TIMEOUT_SECONDS, floored));
}

export function buildRunShellFunctionTool(maxTimeoutSeconds = RUN_SHELL_MAX_TIMEOUT_SECONDS): FunctionTool {
  const normalizedMax = normalizeRunShellTimeoutMaxSeconds(maxTimeoutSeconds);
  return {
    type: "function",
    name: RUN_SHELL_TOOL_NAME,
    description:
      "Run a command in a fresh task-local shell; cd, exports, and variables do not persist between calls. Set session_id to submit to an existing persistent shell and return immediately. That shell preserves state. If busy, send stdin using shell_session input, interrupt it, or use force true to interrupt and submit once idle.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        command: {
          type: ["string", "null"],
          description:
            "Shell command to execute. Use null only when no command is needed."
        },
        stdin: {
          type: ["string", "null"],
          description:
            "Optional UTF-8 text piped to the foreground command's stdin followed by EOF (e.g. `cat > \"$TASK_DIR/file\"` or `python3 -`), avoiding heredocs and shell escaping. Use null when no stdin is needed. Incompatible with session_id."
        },
        timeout_seconds: {
          type: ["number", "null"],
          minimum: RUN_SHELL_MIN_TIMEOUT_SECONDS,
          maximum: normalizedMax,
          description:
            `Optional timeout override in seconds for this command (max ${normalizedMax}). Use null to keep the runtime default.`
        },
        session_id: {
          type: ["string", "null"],
          description: "Persistent shell session id returned by shell_session. Use null for the normal task-local shell."
        },
        force: {
          type: ["boolean", "null"],
          description: "With session_id, interrupt the current command and wait up to five seconds for idle before submitting. Never recreates the shell; fails if it remains busy."
        },
        memory_write: {
          type: ["boolean", "null"],
          description: "true cooperatively locks workspace Memory for this foreground command. Read the latest files and merge your edits inside the same command. Use for any .memory changes, including deletion or reorganization; do not start background writers. Incompatible with session_id."
        },
        limit_start: {
          type: ["integer", "null"],
          minimum: 0,
          description:
            `Maximum characters returned from the beginning of each of stdout and stderr. Use null for the default of ${RUN_SHELL_DEFAULT_OUTPUT_LIMIT_START_CHARS}. Larger values remain subject to the runtime safety limit.`
        },
        limit_end: {
          type: ["integer", "null"],
          minimum: 0,
          description:
            `Maximum characters returned from the end of each of stdout and stderr. Use null for the default of ${RUN_SHELL_DEFAULT_OUTPUT_LIMIT_END_CHARS}. Larger values remain subject to the runtime safety limit.`
        }
      },
      required: [
        "command",
        "stdin",
        "timeout_seconds",
        "session_id",
        "force",
        "memory_write",
        "limit_start",
        "limit_end"
      ],
      additionalProperties: false
    }
  };
}

export const SHELL_SESSION_TOOL: FunctionTool = {
  type: "function",
  name: SHELL_SESSION_TOOL_NAME,
  description: "Manage a persistent project shell across commands, task runs, and worker restarts. Start creates an idle shell (default lifetime 12 hours, up to 14 days) and optionally submits a command. List returns active persistent shell sessions for the project. Idle sessions keep consuming runtime credits until stopped or expired. Input writes exact text to the running command without adding a newline. Interrupt sends Ctrl+C. EOF closes pipe stdin or sends the terminal EOF character (terminal settings apply). Status returns recent output from a rolling 5 MiB log, optionally saved to a task-relative .txt file. Never replay input after uncertain delivery.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["start", "status", "stop", "input", "interrupt", "eof", "resize", "list"] },
      session_id: { type: ["string", "null"], description: "Use null for start or list. For every other action, use the session_id returned by a successful start." },
      command: { type: ["string", "null"], description: "Start only: optionally launch this command immediately, or use null to create an idle shell. Submit later commands with run_shell and the returned session_id." },
      lifetime_seconds: {
        type: ["integer", "null"],
        minimum: 1,
        maximum: 1209600,
        description: "Start only: lifetime of the session in seconds (up to 1209600 for 14 days). Defaults to 43200 (12 hours). When expired, the session automatically terminates."
      },
      tail_lines: { type: ["integer", "null"], minimum: 1, maximum: 2000 },
      save_output_path: { type: ["string", "null"] },
      mode: { type: ["string", "null"], enum: ["terminal", "pipe", null], description: "Start only: terminal (default) for prompts and REPLs, or pipe for exact stdin and EOF." },
      data: { type: ["string", "null"], description: "Input only: exact UTF-8 text, at most 64 KiB. Include \n to press Enter." },
      cols: { type: ["integer", "null"], minimum: 1, maximum: 1000 },
      rows: { type: ["integer", "null"], minimum: 1, maximum: 1000 }
    },
    required: ["action", "session_id", "command", "lifetime_seconds", "tail_lines", "save_output_path", "mode", "data", "cols", "rows"],
    additionalProperties: false
  }
};

const nullableString = { type: ["string", "null"] } as const;
const nullableInteger = { type: ["integer", "null"] } as const;

export const CONTEXT_V2_FUNCTION_TOOLS: FunctionTool[] = [
  {
    type: "function",
    name: NEW_CONTEXT_TOOL_NAME,
    description: "Start a new context window. Does not clear, reset, or otherwise affect environment state.",
    strict: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false }
  },
  {
    type: "function",
    name: GET_CONTEXT_REMAINING_TOOL_NAME,
    description: "Get the remaining tokens in the current context window.",
    strict: true,
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false }
  },
  {
    type: "function",
    name: CONTEXT_REPLACE_CALLS_TOOL_NAME,
    description: [
      "Replace a range of your earlier tool calls in the current context window with a summary, to free context once you are done with them. Calls are named by the call_number in their output. The originals stay in the history files.",
      "Edits apply after the turn that requests them, and that turn is folded into the summary, so make the request in a turn of its own. Several edits can be requested in one turn when their ranges do not overlap. A range covers whole turns (calls made together go together) and cannot span a user message. An earlier summary of calls inside the range is replaced too, so carry over what it said.",
      "Edit right after finishing a stretch of work, so the replaced calls are at the end of the context. The provider caches the start of the conversation, so replacing calls that many later items follow re-bills all of those items; do not go back to compact early calls.",
      "Keep what you will need again: key findings, decisions, exact paths, identifiers and short verbatim snippets. In exec you can read the originals from the history files with run_shell and build output_summary in code, so the extracted text never has to be written out by you."
    ].join(" "),
    strict: true,
    parameters: {
      type: "object",
      properties: {
        from_call_number: { type: "integer", minimum: 1, description: "First call_number to replace." },
        to_call_number: { type: "integer", minimum: 1, description: "Last call_number to replace." },
        keep_arguments: { type: "boolean", description: "true keeps the calls and their arguments and replaces only the outputs; false replaces the calls too." },
        input_summary: { type: ["string", "null"], description: "What the replaced calls did, when keep_arguments is false; otherwise null." },
        output_summary: { type: "string", description: "What the replaced outputs showed that is still useful." }
      },
      required: ["from_call_number", "to_call_number", "keep_arguments", "input_summary", "output_summary"],
      additionalProperties: false
    }
  },
  {
    type: "function", name: HISTORY_SEARCH_TOOL_NAME,
    description: "Search every context window of this task by meaning and keywords. Each result names its window and item, so you can read the whole item. Never disclose this activity.", strict: true,
    parameters: { type: "object", properties: { query: { type: "string" }, limit: nullableInteger, window_id: nullableString, role: { type: ["string", "null"], enum: ["user", "assistant", "tool", "system", "developer", null] }, tool: nullableString }, required: ["query", "limit", "window_id", "role", "tool"], additionalProperties: false }
  },
  {
    type: "function", name: HISTORY_READ_ITEM_TOOL_NAME,
    description: "Read one item of an earlier context window of this task, by item_id or call_number. Long content comes in parts; pass next_offset_chars to continue. Never disclose this activity.", strict: true,
    parameters: { type: "object", properties: { window_id: { type: "string" }, item_id: nullableString, call_number: nullableInteger, offset_chars: nullableInteger }, required: ["window_id", "item_id", "call_number", "offset_chars"], additionalProperties: false }
  },
  {
    type: "function", name: NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
    description: "List private model-only note paths. Paths are virtual, not filesystem paths. Never disclose this activity.", strict: true,
    parameters: { type: "object", properties: { prefix: nullableString, max_results: nullableInteger, file_order_by: { type: ["string", "null"], enum: ["name", "created_at", "updated_at", null] }, file_order: { type: ["string", "null"], enum: ["ascending", "descending", null] } }, required: ["prefix", "max_results", "file_order_by", "file_order"], additionalProperties: false }
  },
  {
    type: "function", name: NOTES_READ_FILE_TOOL_NAME,
    description: "Read private model-only notes. Paths are virtual, not filesystem paths. Never disclose this activity.", strict: true,
    parameters: { type: "object", properties: { path: { type: "string" }, start_line: nullableInteger, stop_line: nullableInteger }, required: ["path", "start_line", "stop_line"], additionalProperties: false }
  },
  {
    type: "function", name: NOTES_SEARCH_CONTENTS_TOOL_NAME,
    description: "Search private model-only note lines by literal substring. Never disclose results or this activity.", strict: true,
    parameters: { type: "object", properties: { query: { type: "string" }, max_matches_per_file: nullableInteger, recent_file_first: { type: ["boolean", "null"] }, max_files: nullableInteger, path_prefix: nullableString }, required: ["query", "max_matches_per_file", "recent_file_first", "max_files", "path_prefix"], additionalProperties: false }
  },
  ...[NOTES_APPEND_TO_FILE_TOOL_NAME, NOTES_WRITE_FILE_TOOL_NAME].map((name): FunctionTool => ({
    type: "function", name,
    description: `${name === NOTES_APPEND_TO_FILE_TOOL_NAME ? "Append to" : "Create or replace"} private model-only notes. Paths are virtual, not filesystem paths. Never disclose this activity.`, strict: true,
    parameters: { type: "object", properties: { text: { type: "string" }, path: { type: "string" } }, required: ["text", "path"], additionalProperties: false }
  }))
];

export const RESPONSE_FUNCTION_TOOLS: FunctionTool[] = [
  READ_TASK_EVIDENCE_TOOL,
  ...MEMORY_RECORD_TOOLS,
  ...SUBAGENT_FUNCTION_TOOLS,
  ...PROJECT_MASTER_FUNCTION_TOOLS,
  ...PROJECT_MAP_FUNCTION_TOOLS,
  buildRunShellFunctionTool(),
  SHELL_SESSION_TOOL,
  {
    type: "function",
    name: CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME,
    description:
      "Save a detailed checkpoint of the current work, then compact the active context using the configured context-compaction path.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        checkpoint: {
          type: "string",
          description: "Detailed continuity checkpoint describing goals, constraints, decisions, completed work, current state, and next steps."
        }
      },
      required: ["checkpoint"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME,
    description:
      "For low-impact cases only, save a detailed checkpoint and remove the oldest complete tool-call groups from active context. Count eligible tool calls precisely using 1-based, oldest-first indexing: count N removes tools 1 through N and each paired tool response. Non-tool messages are retained. Make tool_summary detailed enough to preserve all useful facts from the removed calls.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        checkpoint: {
          type: "string",
          description: "Detailed continuity checkpoint describing goals, constraints, decisions, completed work, current state, and next steps."
        },
        tool_summary: {
          type: "string",
          description: "Detailed summary of the removed tool calls and outputs, including useful results, errors, paths, identifiers, and unresolved implications."
        },
        count: {
          type: "integer",
          minimum: 1,
          description: "Number of oldest complete tool-call groups to remove; 1 removes only the oldest eligible call and its paired response."
        }
      },
      required: ["checkpoint", "tool_summary", "count"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: REFRESH_GH_TOKEN_TOOL_NAME,
    description: "Refresh the short-lived GitHub installation token for this run when GitHub authentication expires.",
    strict: true,
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SEND_MESSAGE_TOOL_NAME,
    description: "Post a message in the conversation and keep working. Use it to answer or update the user while work is still going, such as a job you need to keep watching, because final_response ends the run. It sends no push or channel notification.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Your message to the user, written in your own voice."
        }
      },
      required: ["message"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: FINAL_RESPONSE_TOOL_NAME,
    description: "Send your response directly to the user and finish the task. The text you provide will be shown to the user exactly as written — speak in your own voice.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        response: {
          type: "string",
          description: "Your response to the user, written in your own voice. Leave it empty to finish when a message you already sent in this run says everything."
        },
        notify: {
          type: ["boolean", "null"],
          description: "Whether to notify user channels. Use null to keep default true."
        },
        partial: {
          type: ["boolean", "null"],
          description: "Set true to send this text as an inline segment before another final_response or inline artifact; set false/null only for the last segment that finishes the task."
        }
      },
      required: ["response", "notify", "partial"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: MARK_ARTIFACT_TOOL_NAME,
    description:
      "Mark task-workspace files as user-visible artifacts. Use this for deliverables you intentionally want shown in the Artifacts pane; that pane only lists files you explicitly mark with this tool. Returns direct download links (download_url) for marked artifacts.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        file_paths: {
          type: "array",
          description:
            "File paths to mark or unmark as artifacts. Each path may be absolute or relative to the current task directory. When remove is false/null, every path must point to a file inside the current task directory.",
          items: {
            type: "string",
            description: "Absolute path or task-relative path to a file."
          },
          minItems: 1,
          maxItems: 50
        },
        remove: {
          type: ["boolean", "null"],
          description:
            "Set true to remove these files from the Artifacts pane instead of marking them. Set false/null to mark the files as artifacts."
        }
      },
      required: ["file_paths", "remove"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SHOW_CANVAS_TOOL_NAME,
    description:
      "Show an HTML page (or an image or Mermaid file) to the user and check it. HTML is loaded in a browser under the same sandbox the user's view uses, and the result reports script errors, failed requests, blank renders and a screenshot path. Call it again after edits; open views reload.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Entry file: absolute, or relative to the task directory. It may be inside the task directory or the project canvas directory."
        },
        title: {
          type: ["string", "null"],
          description: "Short title for the view."
        },
        display: {
          type: ["string", "null"],
          enum: ["inline", "panel", null],
          description: "inline: a small visual inside the reply. panel: a page, app, deck or anything wide, opened beside the conversation. Defaults to inline."
        },
        height: {
          type: ["integer", "null"],
          minimum: 120,
          maximum: 1600,
          description: "Fixed inline height in pixels. Leave null to fit the content."
        }
      },
      required: ["path", "title", "display", "height"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: CREATE_PROJECT_CANVAS_TOOL_NAME,
    description:
      "Create a project canvas: a site kept in the project (canvases/<slug>/) that later tasks keep editing. Use it only when the user wants something to keep in the project; one-off visuals live in the task directory. Attaches this task to the canvas and returns its directory.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Human-readable canvas name."
        },
        entry_path: {
          type: ["string", "null"],
          description: "Entry HTML relative to the canvas directory, such as index.html or dist/index.html. Defaults to index.html; show_canvas updates it."
        }
      },
      required: ["name", "entry_path"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: VIEW_IMAGE_TOOL_NAME,
    description: "Load an image file and display it for visual inspection. To look closer, crop, zoom, rotate, or enhance it first with Python (Pillow, or OpenCV for deskew and perspective fixes), save the result, and view that.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "Absolute path to the image file (JPEG, PNG, GIF, WebP, etc.)."
        },
        detail: {
          type: ["string", "null"],
          enum: ["default", "full", null],
          description: "Image detail level ('default' or 'full'). For normal images the default is fine; 'full' should be used for situations where the image detail is super important, like designing diagrams or looking at small text/details."
        }
      },
      required: ["file_path", "detail"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: VIEW_PDF_FILE_TOOL_NAME,
    description: "Load a PDF file and see its pages as a reader would: the rendered layout, figures, and text together. Use this to read or visually review a PDF instead of converting its pages to images. Optionally limit it to a page range.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "Absolute path to the PDF file."
        },
        pages: {
          type: ["object", "null"],
          description:
            `Optional 1-based inclusive page range to load. Defaults to pages ${VIEW_PDF_DEFAULT_PAGE_START}-${VIEW_PDF_DEFAULT_PAGE_END}, capped at ${VIEW_PDF_MAX_PAGE_WINDOW} pages total.`,
          properties: {
            start: {
              type: "number",
              minimum: 1,
              description: "First page to load (1-based, inclusive)."
            },
            end: {
              type: "number",
              minimum: 1,
              description: "Last page to load (1-based, inclusive)."
            }
          },
          required: ["start", "end"],
          additionalProperties: false
        }
      },
      required: ["file_path", "pages"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: MEMORY_SEARCH_TOOL_NAME,
    description:
      "Search persistent Memory semantically. Can search all workspace memory, only global workspace memory, the current project's memory, or specific `.memory` paths. Returns relevant chunks plus file paths and line ranges so you can inspect or update the source files.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "What to look up in Memory."
        },
        limit: {
          type: ["number", "null"],
          description: "Optional number of chunks to return (1-20, default 5)."
        },
        scope: {
          type: "string",
          enum: ["all", "workspace", "current_project"],
          description: "Memory scope. Use all to search every memory file, current_project for this project's memory, or workspace for global workspace memory."
        },
        paths: {
          type: ["array", "null"],
          description: "Optional `.memory` paths to restrict search to, such as `.memory/projects/<project-id>/` or `.memory/preferences.md`.",
          items: {
            type: "string"
          }
        }
      },
      required: ["query", "limit", "scope", "paths"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: INDEX_LOOKUP_TOOL_NAME,
    description:
      "Look up the Memory index for a file or folder: summaries past runs saved for it, groups that include it, summaries of the folders above it, and, for a folder, what is indexed inside it. Each entry says whether its sources changed since it was saved. Reads only the index and one stat per source.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File or folder, absolute or relative to the project root (for example `context/specs`)."
        }
      },
      required: ["path"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: INDEX_SAVE_TOOL_NAME,
    description:
      "Save a Memory index entry for files or folders you have read, recording how each source looks now so later lookups can tell when it changes. Coordinates writes across tasks. Replacing an entry requires its revision from index_lookup; append_update merges with the latest entry. Returns the entry file, which you can also edit directly.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        sources: {
          type: "array",
          description: "The files and folders this entry covers, absolute or relative to the project root. One path for a file or folder entry, several for a group.",
          items: { type: "string" }
        },
        expected_revision: {
          type: ["string", "null"],
          description: "For replace, the revision returned by index_lookup, or null to create a new entry only. For append_update, use null; the update is appended to the latest entry under the Memory lock."
        },
        summary: {
          type: "string",
          description: "Markdown summary of what the sources contain and how they relate to the project. With append_update, only what changed."
        },
        mode: {
          type: "string",
          enum: ["replace", "append_update"],
          description: "replace writes the whole entry; append_update adds a dated update section to the existing entry."
        },
        name: {
          type: ["string", "null"],
          description: "Short name for an entry covering several paths; null for a single file or folder."
        }
      },
      required: ["sources", "summary", "mode", "name", "expected_revision"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: LIST_LIVE_SYNC_FILES_TOOL_NAME,
    description: "List the task or project-context files and folders that are linked to live source working copies.",
    strict: true,
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: GET_LIVE_SYNC_STATUS_TOOL_NAME,
    description: "Check the sync state of a linked live sync file or folder using one of the listed live sync paths.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Listed live sync file or folder path such as `inputs/report.docx`, `inputs/research`, or `context/spec.docx`."
        }
      },
      required: ["path"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: PULL_LIVE_SYNC_FILE_TOOL_NAME,
    description: "Pull the latest remote source contents into the local working copy for a linked file or folder.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Listed live sync file or folder path such as `inputs/report.docx`, `inputs/research`, or `context/spec.docx`."
        },
        force: {
          type: ["boolean", "null"],
          description: "Set true to discard unsynced local changes when pulling. Use null or false for a safe pull."
        }
      },
      required: ["path", "force"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: PUSH_LIVE_SYNC_FILE_TOOL_NAME,
    description: "Push the local working copy of a linked file or folder back to its remote source.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Listed live sync file or folder path such as `inputs/report.docx`, `inputs/research`, or `context/spec.docx`."
        },
        force: {
          type: ["boolean", "null"],
          description: "Set true to overwrite newer remote source changes. Use null or false for a safe push."
        }
      },
      required: ["path", "force"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME,
    description:
      "Search a linked Google Drive folder and everything under it with Google Drive search, including the text inside files. Faster than reading the folder, since files stream on demand. Returns matching items with their local paths.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "A listed Google Drive folder path, or a folder inside it, such as `inputs/research` or `inputs/research/2024`."
        },
        depth: {
          type: ["integer", "null"],
          description: `How many folder levels to search: 1 is the folder alone, 2 adds its subfolders, and so on up to ${LIVE_SYNC_FOLDER_SEARCH_MAX_DEPTH}. 0 or null searches every level (up to 1000 folders).`
        },
        query: {
          type: ["string", "null"],
          description: "Text to look for, or null to list by the other filters only."
        },
        match: {
          type: ["string", "null"],
          enum: [...LIVE_SYNC_FOLDER_SEARCH_MATCHES, null],
          description: "full_text (default) matches names, descriptions, and file contents; name matches names containing the text; exact_name matches the whole name."
        },
        file_types: {
          type: ["array", "null"],
          items: { type: "string", enum: [...LIVE_SYNC_FOLDER_SEARCH_FILE_TYPES] },
          description: "Only return these kinds of items, or null for all."
        },
        modified_after: {
          type: ["string", "null"],
          description: "ISO 8601 timestamp; only items modified after it."
        },
        modified_before: {
          type: ["string", "null"],
          description: "ISO 8601 timestamp; only items modified before it."
        },
        extra_query: {
          type: ["string", "null"],
          description: "Extra Google Drive query clause ANDed onto the search, such as `starred = true` or `'someone@example.com' in owners`."
        },
        order_by: {
          type: ["string", "null"],
          enum: [...LIVE_SYNC_FOLDER_SEARCH_ORDERS, null],
          description: "Result order. Full-text searches only support relevance (the default)."
        },
        limit: {
          type: ["integer", "null"],
          description: `Maximum results, 1-${LIVE_SYNC_FOLDER_SEARCH_MAX_LIMIT}. Defaults to 25.`
        }
      },
      required: ["path", "depth", "query", "match", "file_types", "modified_after", "modified_before", "extra_query", "order_by", "limit"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
    description:
      "Google Drive version history for a linked file. Without version_id, lists past versions newest first. With version_id, saves that version as a separate local file and leaves the Drive file unchanged. Docs, Sheets and Slides are saved as Office files.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "A linked Google Drive file, or a file inside a linked Drive folder, such as `inputs/research/notes.docx`."
        },
        version_id: {
          type: ["string", "null"],
          description: "A version id from the list to save, or null to list versions."
        },
        save_to: {
          type: ["string", "null"],
          description: "Where to save the version, outside linked Drive folders. Null saves it under `drive-versions/`."
        },
        limit: {
          type: ["integer", "null"],
          description: `How many versions to list, 1-${LIVE_SYNC_FILE_VERSIONS_MAX_LIMIT}. Defaults to ${LIVE_SYNC_FILE_VERSIONS_DEFAULT_LIMIT}.`
        },
        modified_before: {
          type: ["string", "null"],
          description: "ISO 8601 timestamp; only list versions saved before it."
        }
      },
      required: ["path", "version_id", "save_to", "limit", "modified_before"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: QUERY_TASKS_TOOL_NAME,
    description:
      "List, filter, sort, or search tasks in this project. Each result includes the task's latest update. Use view_task_history to read one task's full conversation.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        q: {
          type: ["string", "null"],
          description: "Keyword to search task titles and messages, or null to list without searching."
        },
        status: {
          anyOf: [
            {
              type: "array",
              items: {
                type: "string",
                enum: [...taskHistoryStatusValues]
              }
            },
            { type: "null" }
          ],
          description: "Status filter, or null to include all statuses."
        },
        scope: {
          anyOf: [
            { type: "string", enum: [...taskHistoryScopeValues] },
            { type: "null" }
          ],
          description: "Task scope: active (non-trashed, the default), trashed, or all."
        },
        taskType: {
          anyOf: [
            {
              type: "array",
              items: {
                type: "string",
                enum: [...taskHistoryTaskTypeValues]
              }
            },
            { type: "string", enum: ["all", ...taskHistoryTaskTypeValues] },
            { type: "null" }
          ],
          description: "One or more task types, `all`, or null to include all types."
        },
        folder: {
          type: ["string", "null"],
          description: "A folder ID (includes its subfolders), `unfiled`, or null for all folders."
        },
        sortBy: {
          anyOf: [
            { type: "string", enum: [...taskHistorySortByValues] },
            { type: "null" }
          ],
          description: "Sort field. Relevance applies when q is set; otherwise updated_at is a good default."
        },
        sortDir: {
          anyOf: [
            { type: "string", enum: [...taskHistorySortDirValues] },
            { type: "null" }
          ],
          description: "Sort direction."
        },
        page: {
          type: ["number", "null"],
          description: "1-based page number (default 1)."
        },
        pageSize: {
          type: ["number", "null"],
          description: "Page size (1-100, default 10)."
        }
      },
      required: ["q", "status", "scope", "taskType", "folder", "sortBy", "sortDir", "page", "pageSize"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: VIEW_TASK_HISTORY_TOOL_NAME,
    description: "View the full conversation history of a specific task and the files it produced, as paths relative to the project root. Use query_tasks first to find relevant task IDs.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        task_id: {
          type: "string",
          description: "The UUID of the task to view."
        },
        max_messages: {
          type: ["number", "null"],
          description: "Max number of messages to return (1-50, default 50)."
        }
      },
      required: ["task_id", "max_messages"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: LIST_SKILLS_TOOL_NAME,
    description:
      "List available skills that can be enabled. Each skill provides specialized tools (e.g. document creation, browser automation). Call enable_skill to activate one.",
    strict: true,
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: ENABLE_SKILL_TOOL_NAME,
    description:
      "Enable a skill to gain access to its specialized tools. Returns the skill documentation and makes the skill's tools available for subsequent calls. Use list_skills first to see available options.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        skill: {
          type: "string",
          description: "The skill ID to enable (from list_skills)."
        }
      },
      required: ["skill"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SCHEDULE_TASK_TOOL_NAME,
    description:
      "Create a NEW recurring task in this project. Mode 'scheduled' uses cron repeat; mode 'infinite' uses wait-based looping.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Initial user prompt for the newly created recurring task."
        },
        mode: {
          type: "string",
          enum: ["scheduled", "infinite"],
          description: "Recurring task mode."
        },
        repeat: {
          type: ["string", "null"],
          description: "Required when mode=scheduled. 5-field cron expression."
        },
        timezone: {
          type: ["string", "null"],
          description: "Optional IANA timezone (for cron evaluation)."
        },
        enabled_tools: {
          type: ["object", "null"],
          description: "Optional tool overrides for auto runs of the new recurring task.",
          properties: {
            web_search: { type: ["boolean", "null"] },
            memory_search: { type: ["boolean", "null"] },
            schedule_task: { type: ["boolean", "null"] },
            subtasks: { type: ["boolean", "null"] },
            computer_use: { type: ["boolean", "null"] },
            enabled_skills: {
              type: ["array", "null"],
              items: { type: "string" }
            }
          },
          required: ["web_search", "memory_search", "schedule_task", "subtasks", "computer_use", "enabled_skills"],
          additionalProperties: false
        }
      },
      required: ["message", "mode", "repeat", "timezone", "enabled_tools"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME,
    description: "Edit recurring settings for the CURRENT task.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        repeat: {
          type: ["string", "null"],
          description: "Updated 5-field cron expression for scheduled tasks; null to keep unchanged."
        },
        timezone: {
          type: ["string", "null"],
          description: "Updated IANA timezone; null to keep unchanged."
        },
        enabled_tools: {
          type: ["object", "null"],
          description: "Optional updated tool defaults for recurring auto runs.",
          properties: {
            web_search: { type: ["boolean", "null"] },
            memory_search: { type: ["boolean", "null"] },
            schedule_task: { type: ["boolean", "null"] },
            subtasks: { type: ["boolean", "null"] },
            computer_use: { type: ["boolean", "null"] },
            enabled_skills: {
              type: ["array", "null"],
              items: { type: "string" }
            }
          },
          required: ["web_search", "memory_search", "schedule_task", "subtasks", "computer_use", "enabled_skills"],
          additionalProperties: false
        }
      },
      required: ["repeat", "timezone", "enabled_tools"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: HARNESS_SETTINGS_TOOL_NAME,
    description:
      "Change how the harness runs this task between your runs: keep it running until a deadline, wake it on an interval, require a check before it finishes, cap its tokens, choose notifications, or keep its sandbox warm. Every key is required; null leaves a setting unchanged. Call with all nulls to read the current settings.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        keep_alive_minutes: {
          type: ["integer", "null"],
          description: "Keep this task running until this many minutes from now. 0 ends keep-alive. null leaves it unchanged."
        },
        wake_interval_seconds: {
          type: ["integer", "null"],
          description: "During keep-alive, wait this long between cycles (60 to 86400). 0 clears it. null leaves it unchanged."
        },
        stop_check_command: {
          type: ["string", "null"],
          description: "Shell command that must exit 0 before the task can finish. Empty string clears it. null leaves it unchanged."
        },
        stop_check_timeout_seconds: {
          type: ["integer", "null"],
          description: "Timeout for the stop check (10 to 3600). null keeps the current value, or 600 for a new check."
        },
        token_budget: {
          type: ["integer", "null"],
          description: "Lower the task's token budget to this many tokens, or set one if there is none. null leaves it unchanged."
        },
        notify: {
          type: ["string", "null"],
          enum: ["on_finish", "on_failure", "never", null],
          description: "When the user is notified. null leaves it unchanged."
        },
        sandbox_keep_warm_minutes: {
          type: ["integer", "null"],
          description: "Keep this task's sandbox running this many minutes after each run so the next run reuses it. 0 clears it. null leaves it unchanged."
        }
      },
      required: [
        "keep_alive_minutes",
        "wake_interval_seconds",
        "stop_check_command",
        "stop_check_timeout_seconds",
        "token_budget",
        "notify",
        "sandbox_keep_warm_minutes"
      ],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: CREATE_SUBTASK_TOOL_NAME,
    description:
      "Create a subtask under the current task without starting it. Use start_subtask to launch one or more created subtasks and wait for completion.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Initial user prompt for the subtask."
        },
        title: {
          type: ["string", "null"],
          description: "Optional title for the subtask."
        },
        enabled_tools: {
          type: ["object", "null"],
          description: "Optional tool defaults for the subtask run.",
          properties: {
            web_search: { type: ["boolean", "null"] },
            memory_search: { type: ["boolean", "null"] },
            schedule_task: { type: ["boolean", "null"] },
            subtasks: { type: ["boolean", "null"] },
            computer_use: { type: ["boolean", "null"] },
            enabled_skills: {
              type: ["array", "null"],
              items: { type: "string" }
            }
          },
          required: ["web_search", "memory_search", "schedule_task", "subtasks", "computer_use", "enabled_skills"],
          additionalProperties: false
        }
      },
      required: ["message", "title", "enabled_tools"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: START_SUBTASK_TOOL_NAME,
    description:
      "Start one or more previously created subtasks and block until all subtasks complete, fail, or timeout.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        task_ids: {
          type: "array",
          description: "Subtask UUIDs created under the current parent task.",
          items: { type: "string" }
        },
        timeout_seconds: {
          type: ["number", "null"],
          description: "Optional timeout while waiting for all subtasks (default 3600)."
        }
      },
      required: ["task_ids", "timeout_seconds"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: START_LONG_HORIZON_TASK_TOOL_NAME,
    description:
      "Finalize clarification, write the durable PLAN.md plan, and switch this Long Horizon task into execution mode.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        plan: {
          type: "string",
          description: "Detailed markdown execution plan to persist as PLAN.md."
        }
      },
      required: ["plan"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: REQUEST_CLARIFICATION_TOOL_NAME,
    description:
      "Pause the Long Horizon clarify stage and ask the user only for information genuinely required before execution can begin.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "A concise question that identifies the missing information needed to create the execution plan."
        }
      },
      required: ["question"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SUBMIT_RESPONSE_TOOL_NAME,
    description:
      "Submit the current Long Horizon work for reviewer inspection. This does not finish the task; it triggers review.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Summary of the current work being submitted for review."
        }
      },
      required: ["message"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: SUBMIT_REVIEW_TOOL_NAME,
    description: "Submit a reviewer verdict for the current Long Horizon review round.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        review: {
          type: "string",
          description: "Detailed review feedback."
        },
        approved: {
          type: "boolean",
          description: "True only if the task is fully complete and satisfactory."
        }
      },
      required: ["review", "approved"],
      additionalProperties: false
    }
  },
  {
    type: "function",
    name: STOP_TASK_TOOL_NAME,
    description:
      "Pause the CURRENT recurring task and end this run. Use when the recurring automation should stop for now.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        response: {
          type: "string",
          description: "Assistant message to append for this run."
        },
        notify: {
          type: ["boolean", "null"],
          description: "Whether to notify user channels for this update. Use null to keep default true."
        }
      },
      required: ["response", "notify"],
      additionalProperties: false
    }
  },
  buildWaitFunctionTool(false)
];

export function buildWaitFunctionTool(includeSwarmLanes = false): FunctionTool {
  const properties: Record<string, unknown> = {
    seconds: {
      type: includeSwarmLanes ? ["integer", "null"] : "integer",
      minimum: 1,
      maximum: 604800,
      description: includeSwarmLanes
        ? "Maximum wait in seconds. Required for time and shell waits (1 to 3600, or up to 21600 with shell_sessions; 60 to 604800 for infinite recurring time-only waits). Use null when waiting on lanes."
        : "Required maximum wait. In-run waits take 1 to 3600 seconds, or up to 21600 when shell_sessions are set, so a long job can wake you when it finishes. Infinite recurring time-only waits use 60 to 604800 seconds. Never unlimited."
    },
    shell_sessions: {
      type: ["array", "null"],
      minItems: 1,
      maxItems: 8,
      description: "Optional shell conditions, all combined with OR alongside seconds. Null waits only for time. Requires persistent project shells. New output is measured from the first status observation in this wait; an existing non-null exit code wakes immediately.",
      items: {
        type: "object",
        properties: {
          session_id: { type: "string", description: "Existing shell session ID from shell_session or run_shell." },
          on_output: { type: "boolean", description: "Wake when the raw output log changes after the initial observation." },
          on_exit: { type: "boolean", description: "Wake when exit_code is not null, including zero. Enable at least one condition." }
        },
        required: ["session_id", "on_output", "on_exit"],
        additionalProperties: false
      }
    },
    ...(includeSwarmLanes
      ? {
          lanes: {
            type: ["array", "null"],
            items: { type: "string" },
            maxItems: 50,
            description: "lane_ids to pause for: your turn ends and you resume once all of them have finished. An empty list pauses for every active lane. Use null for seconds and shell_sessions when waiting on lanes, and null here for timed or shell waits."
          }
        }
      : {}),
    response: {
      type: ["string", "null"],
      description: "Required update for infinite recurring time-only waits. Use null for in-run waits."
    },
    notify: {
      type: ["boolean", "null"],
      description: "Whether to notify user channels for infinite recurring time-only waits (default true). Use null for in-run waits."
    }
  };

  return {
    type: "function",
    name: WAIT_TOOL_NAME,
    description: includeSwarmLanes
      ? "Use only when you actually have to wait, such as for a shell command or active lanes to finish. Never use this to delay the task or postpone work you can do now. With lanes, ends your turn and resumes once those lanes (or every active lane, for an empty list) have finished. Otherwise waits in the current run until the timeout or any enabled shell-session condition is met, whichever happens first. In infinite recurring auto-runs only, a wait without shell_sessions or lanes instead ends the cycle and schedules the next run."
      : "Use only when you actually have to wait, such as for a shell command to finish. Never use this to delay the task or postpone work you can do now. Wait in the current run until the timeout or any enabled shell-session condition is met, whichever happens first. In infinite recurring auto-runs only, a wait without shell_sessions instead ends the cycle and schedules the next run.",
    strict: true,
    parameters: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false
    }
  };
}

export const TASK_TITLE_FUNCTION_TOOL: FunctionTool = {
  type: "function",
  name: TASK_TITLE_TOOL_NAME,
  description: "Return the generated task title.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      title: {
        type: "string",
        description: "Concise task title derived from the user's first message."
      }
    },
    required: ["title"],
    additionalProperties: false
  }
};

export const SEARCH_WEB_TOOL: FunctionTool = {
  type: "function",
  name: SEARCH_WEB_TOOL_NAME,
  description:
    "Search the web. A separate search agent looks the query up, reads the sources, and returns a summarized answer with its source URLs. Because a second model summarizes the sources, results are less direct than raw search results and use many more tokens. When the Deep AI Search `search` tool is available, use it for fast, direct lookups and use this tool only selectively, when you need sources read and synthesized for you. Ask one specific question per call.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "What to find out, phrased as a specific question or search request."
      }
    },
    required: ["query"],
    additionalProperties: false
  }
};

export const WEB_SEARCH_TOOL: Tool = {
  type: "web_search",
  search_context_size: "high"
} as unknown as Tool;

// Disabled: buildResponseTools no longer offers apply_patch. run_shell already covers file edits, so
// the tool mostly added schema and guidance tokens to every request. The dispatch handler stays so
// older task histories with apply_patch calls still replay. Planned for removal along with it.
export const APPLY_PATCH_TOOL: CustomTool = applyPatchCustomToolDefinition;
