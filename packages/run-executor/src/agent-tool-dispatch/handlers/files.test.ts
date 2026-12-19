import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { handleViewFileNative } from "./files.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true }).catch(() => undefined);
  }
});

function makeCall(filePath: string): ResponseFunctionToolCall {
  return {
    type: "function_call",
    call_id: "call-native-1",
    name: "view_file_native",
    arguments: JSON.stringify({ file_path: filePath })
  };
}

function makeState(): ToolDispatchState {
  return {
    stepCount: 0,
    conversationItems: [],
    runPersistedItems: []
  } as unknown as ToolDispatchState;
}

function makeContext(rootDir: string, stageNativeFile?: ToolDispatchContext["stageNativeFile"]): ToolDispatchContext {
  return {
    taskId: "task-1",
    runId: "run-1",
    taskDir: rootDir,
    taskScratchDir: rootDir,
    envRoot: rootDir,
    workspaceRoot: rootDir,
    liveSyncFiles: [],
    control: {
      emitEvent: vi.fn(async () => undefined),
      appendMessage: vi.fn(async () => ({ id: "msg-1" })),
      selectBranch: vi.fn(async () => undefined)
    },
    getCurrentLeafMessageId: () => null,
    setCurrentLeafMessageId: vi.fn(),
    assertNotCancelled: vi.fn(async () => undefined),
    ...(stageNativeFile ? { stageNativeFile } : {})
  } as unknown as ToolDispatchContext;
}

describe("handleViewFileNative", () => {
  it("stages any workspace file without MIME gating and emits no base64 shownItems", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-view-native-"));
    tempDirs.push(dir);
    const audioPath = path.join(dir, "sample.wav");
    await fs.writeFile(audioPath, Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt "));

    const stageNativeFile = vi.fn(async (input) => ({
      stagedPath: `/tmp/media/${input.fileName}`,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes
    }));
    const result = await handleViewFileNative(makeCall(audioPath), makeContext(dir, stageNativeFile), makeState());

    expect(stageNativeFile).toHaveBeenCalledWith(expect.objectContaining({
      fileName: "sample.wav",
      mimeType: "audio/wav",
      sizeBytes: 16
    }));
    expect(result.shownItems).toBeUndefined();
    expect(result.output).toMatchObject({
      ok: true,
      staged_path: "/tmp/media/sample.wav",
      mime_type: "audio/wav",
      size_bytes: 16
    });
  });

  it("stages files with unknown MIME types without failing", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-view-native-raw-"));
    tempDirs.push(dir);
    const customPath = path.join(dir, "notes.custom");
    await fs.writeFile(customPath, "plain custom data");

    const stageNativeFile = vi.fn(async (input) => ({
      stagedPath: `/tmp/media/${input.fileName}`,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes
    }));
    const result = await handleViewFileNative(makeCall(customPath), makeContext(dir, stageNativeFile), makeState());

    expect(stageNativeFile).toHaveBeenCalledWith(expect.objectContaining({
      fileName: "notes.custom",
      mimeType: null
    }));
    expect(result.output).toMatchObject({ ok: true, staged_path: "/tmp/media/notes.custom" });
  });

  it("rejects files outside readable workspace roots", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-view-native-root-"));
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-view-native-outside-"));
    tempDirs.push(dir, outsideDir);
    const secretPath = path.join(outsideDir, "secret.txt");
    await fs.writeFile(secretPath, "secret");

    const stageNativeFile = vi.fn();
    const result = await handleViewFileNative(makeCall(secretPath), makeContext(dir, stageNativeFile), makeState());

    expect(stageNativeFile).not.toHaveBeenCalled();
    expect(JSON.stringify(result.output)).toContain("Failed to stage file");
  });

  it("returns an error when the runtime does not provide stageNativeFile", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-view-native-nostage-"));
    tempDirs.push(dir);
    const result = await handleViewFileNative(makeCall(path.join(dir, "a.png")), makeContext(dir), makeState());

    expect(JSON.stringify(result.output)).toContain("only available on runtimes with native file viewing");
  });
});
