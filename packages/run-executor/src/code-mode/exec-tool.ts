import type { FunctionTool } from "openai/resources/responses/responses";
import { z } from "zod";
import { MAX_PARALLEL_TOOL_CALLS } from "./script-runtime.js";
import { SEARCH_TOOLS_TOOL_NAME } from "./search-tools-tool.js";
import { groupColdTools, isLoadedOnDemand, type ToolCatalogGroup } from "./tool-catalog.js";

export const EXEC_TOOL_NAME = "exec";

export const execInputEntrySchema = z.object({
  // "__proto__" would set the prototype of `inputs` instead of adding a property.
  name: z.string().min(1).refine((name) => name !== "__proto__", "An input can't be named __proto__."),
  value: z.string()
}).strict();

export const execArgumentsSchema = z.object({
  code: z.string().nullable().optional(),
  script_path: z.string().nullable().optional(),
  inputs: z.array(execInputEntrySchema).nullable().optional(),
  timeout_seconds: z.number().positive().nullable().optional(),
  summary: z.string().nullable().optional()
}).strict().superRefine((value, ctx) => {
  const hasCode = typeof value.code === "string" && value.code.trim().length > 0;
  const hasScriptPath = typeof value.script_path === "string" && value.script_path.trim().length > 0;
  if (!hasCode && !hasScriptPath) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide either code or script_path." });
  }
  if (hasCode && hasScriptPath) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide either code or script_path, not both." });
  }
  const seen = new Set<string>();
  for (const entry of value.inputs ?? []) {
    if (seen.has(entry.name)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate input name: "${entry.name}".` });
    }
    seen.add(entry.name);
  }
});

export type ExecArguments = z.infer<typeof execArgumentsSchema>;

const EXEC_DESCRIPTION = [
  "Run JavaScript that calls your other tools, so several steps happen in one go: chain calls, loop over results, and keep only what you need.",
  "Each tool is an async function on `tools` that takes one arguments object and resolves to the tool's result. Omitted nullable arguments are sent as null, and a failed tool usually resolves to an object with an `error` field.",
  `Independent calls can run in parallel with Promise.all; up to ${MAX_PARALLEL_TOOL_CALLS} run at once. Only what you console.log and return comes back to you, so trim large outputs in the script. Images and PDFs that tools load are shown to you after exec returns.`,
  "The code runs as the body of an async function. `process.env` holds the same variables run_shell sees, such as TASK_DIR, TASK_INPUT_DIR, and TASK_SCRATCH_DIR. There is no filesystem, network, Buffer, or other Node API besides `tools`, and nothing carries over between exec calls.",
  "Pass large or quote-heavy text (HTML, code, markdown, JSON) in `inputs` instead of embedding it in JS template literals: each entry becomes read-only `inputs.<name>` without JS parsing, and you can pipe it straight into `run_shell` via `stdin` with no heredoc or shell escaping.",
  "If a large script fails, it is saved under `$TASK_SCRATCH_DIR/failed-exec/` so you can patch it in place and re-run it with `script_path` instead of rewriting it."
].join(" ");

function renderGroupLine(group: ToolCatalogGroup): string {
  return `- ${group.id}: ${group.tools.map((tool) => tool.name).join(", ")}`;
}

const LOOKUP_GUIDANCE = [
  "The tools you use most are documented in the system prompt.",
  `Look up any other tool with ${SEARCH_TOOLS_TOOL_NAME} before its first use: pass a group or query with full_docs: true to get arguments in one call, or pass exact names.`,
  "Tools that enable_skill loads join `tools` under the names it lists."
].join(" ");

// Warm tools' signatures live in the system prompt (see code-mode-prompt.ts), not here.
function describeTools(nestedTools: FunctionTool[]): string {
  const listedGroups = groupColdTools(nestedTools.filter((tool) => !isLoadedOnDemand(tool)));
  return [
    EXEC_DESCRIPTION,
    [LOOKUP_GUIDANCE, ...(listedGroups.length > 0 ? ["More tools, by group:", ...listedGroups.map(renderGroupLine)] : [])].join("\n")
  ].join("\n\n");
}

export function buildExecTool(nestedTools: FunctionTool[], maxTimeoutSeconds: number): FunctionTool {
  return {
    type: "function",
    name: EXEC_TOOL_NAME,
    description: describeTools(nestedTools),
    strict: true,
    parameters: {
      type: "object",
      properties: {
        code: {
          type: ["string", "null"],
          description: "JavaScript to run, e.g. `const out = await tools.run_shell({ command: \"ls\" }); console.log(out.stdout);`. Use null when passing script_path."
        },
        script_path: {
          type: ["string", "null"],
          description: "Path to a `.js` file to run instead of inline code (relative to `$TASK_DIR` or absolute, such as a saved failed script in `$TASK_SCRATCH_DIR`). Use null when passing inline code."
        },
        inputs: {
          type: ["array", "null"],
          items: {
            type: "object",
            properties: {
              name: {
                type: "string",
                description: "Key exposed on `inputs`, e.g. \"html\"."
              },
              value: {
                type: "string",
                description: "Raw UTF-8 text; never parsed as JavaScript."
              }
            },
            required: ["name", "value"],
            additionalProperties: false
          },
          description: "Optional raw text payloads exposed as read-only `inputs.<name>` inside the script. Use for large or backtick/quote-heavy file contents instead of JS template literals, or pass null."
        },
        timeout_seconds: {
          type: ["number", "null"],
          minimum: 1,
          maximum: maxTimeoutSeconds,
          description: `Limit for the whole script in seconds (max ${maxTimeoutSeconds}). A tool call already running finishes first. Use null for the default.`
        },
        summary: {
          type: ["string", "null"],
          description: "One short line the user sees when you move on to a different kind of work, e.g. \"Checking which tests fail\". The last line stays shown until you set a new one, so use null for follow-ups to the same work, such as a fix, a retry or a small edit."
        }
      },
      required: ["code", "script_path", "inputs", "timeout_seconds", "summary"],
      additionalProperties: false
    }
  };
}
