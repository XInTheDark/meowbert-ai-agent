import path from "node:path";
import { saveShellOutputFile } from "@meowbert/shared";

export const FAILED_EXEC_DIRNAME = "failed-exec";
export const FAILED_EXEC_MIN_SAVE_CHARS = 500;

export interface SavedFailedExec {
  scriptPath: string | null;
  inputPaths: Record<string, string>;
  note: string;
}

function sanitizeInputFileSlug(name: string, index: number): string {
  const slug = name.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
  return slug.length > 0 ? `${slug}-${index + 1}` : `input-${index + 1}`;
}

function formatRecoveryNote(
  scriptPath: string | null,
  scriptChars: number,
  inputPaths: Record<string, string>,
  inputs: Record<string, string>
): string {
  const lines: string[] = [];
  if (scriptPath) {
    lines.push(
      `Saved failed script to ${scriptPath} (${scriptChars.toLocaleString("en-US")} chars). Patch it in place and re-run with exec({ script_path: "${scriptPath}" }) instead of rewriting from scratch.`
    );
  }
  const savedInputs = Object.entries(inputPaths);
  if (savedInputs.length > 0) {
    const listed = savedInputs
      .map(([name, filePath]) => `${name} -> ${filePath} (${(inputs[name]?.length ?? 0).toLocaleString("en-US")} chars)`)
      .join(", ");
    lines.push(`Saved failed inputs: ${listed}. Read them from disk instead of regenerating them.`);
  }
  return lines.join("\n");
}

// Saves non-trivial failed exec scripts and inputs to task scratch so the model can patch or reuse
// them incrementally instead of regenerating large payloads from scratch.
export async function saveFailedExecPayload(input: {
  taskScratchDir: string;
  step: number;
  inlineCode: string | null;
  inputs: Record<string, string>;
}): Promise<SavedFailedExec | null> {
  const code = input.inlineCode ?? "";
  const inputEntries = Object.entries(input.inputs);
  const totalInputChars = inputEntries.reduce((sum, [, value]) => sum + value.length, 0);
  if (code.length < FAILED_EXEC_MIN_SAVE_CHARS && totalInputChars < FAILED_EXEC_MIN_SAVE_CHARS) {
    return null;
  }

  const dir = path.join(input.taskScratchDir, FAILED_EXEC_DIRNAME);
  const prefix = `${Date.now().toString(36)}-step${input.step}`;
  let scriptPath: string | null = null;
  if (code.length > 0) {
    const scriptName = `${prefix}.js`;
    const saved = await saveShellOutputFile({ dir, name: scriptName, text: code }).then(() => true, () => false);
    if (saved) {
      scriptPath = `$TASK_SCRATCH_DIR/${FAILED_EXEC_DIRNAME}/${scriptName}`;
    }
  }

  const inputPaths: Record<string, string> = {};
  for (let index = 0; index < inputEntries.length; index += 1) {
    const [name, value] = inputEntries[index]!;
    const fileName = `${prefix}-input-${sanitizeInputFileSlug(name, index)}.txt`;
    const saved = await saveShellOutputFile({ dir, name: fileName, text: value }).then(() => true, () => false);
    if (saved) {
      inputPaths[name] = `$TASK_SCRATCH_DIR/${FAILED_EXEC_DIRNAME}/${fileName}`;
    }
  }

  if (!scriptPath && Object.keys(inputPaths).length === 0) {
    return null;
  }

  return {
    scriptPath,
    inputPaths,
    note: formatRecoveryNote(scriptPath, code.length, inputPaths, input.inputs)
  };
}
