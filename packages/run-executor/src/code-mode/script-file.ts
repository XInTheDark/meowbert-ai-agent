import path from "node:path";
import { fromSandboxPath } from "@meowbert/shared/docker-sandbox";
import { openReadablePathWithinRoots } from "@meowbert/shared/server-security";
import { resolveToolReadableRoots } from "../agent-tool-dispatch/readable-roots.js";
import type { ToolDispatchContext } from "../agent-tool-dispatch/types.js";

const EXEC_SCRIPT_MAX_BYTES = 4 * 1024 * 1024;

function expandEnvVariables(rawPath: string, env: Record<string, string>): string {
  return rawPath.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, braced?: string, bare?: string) => {
    const key = braced ?? bare ?? "";
    return Object.prototype.hasOwnProperty.call(env, key) ? env[key]! : match;
  });
}

export async function readExecScriptFile(input: {
  scriptPath: string;
  ctx: ToolDispatchContext;
  env: Record<string, string>;
}): Promise<{ code: string; resolvedPath: string }> {
  const expanded = expandEnvVariables(input.scriptPath.trim(), {
    TASK_SCRATCH_DIR: input.ctx.taskScratchDir,
    WORKSPACE_ROOT: input.ctx.workspaceRoot,
    ...input.env
  });
  const hostPath = fromSandboxPath(expanded);
  const candidatePath = path.isAbsolute(hostPath) ? hostPath : path.resolve(input.ctx.taskDir, hostPath);
  const opened = await openReadablePathWithinRoots(resolveToolReadableRoots(input.ctx), candidatePath);
  try {
    const stats = await opened.fileHandle.stat();
    if (!stats.isFile()) {
      throw new Error(`script_path is not a file: ${input.scriptPath}`);
    }
    if (stats.size > EXEC_SCRIPT_MAX_BYTES) {
      throw new Error(`script_path exceeds the 4 MiB limit (${stats.size} bytes).`);
    }
    const code = await opened.fileHandle.readFile({ encoding: "utf8" });
    if (code.trim().length === 0) {
      throw new Error(`script_path is empty: ${input.scriptPath}`);
    }
    return { code, resolvedPath: opened.realPath };
  } finally {
    await opened.fileHandle.close();
  }
}
