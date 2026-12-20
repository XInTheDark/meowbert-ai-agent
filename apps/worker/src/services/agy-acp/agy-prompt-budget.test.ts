import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractFollowUpPromptBundle,
  extractInitialPromptBundle,
  type BridgeMcpToolResult
} from "@meowbert/run-executor/bridge/index";
import { prepareAgySessionPrompt, utf8Bytes } from "./agy-prompt-budget.js";

const tempDirs: string[] = [];

async function makeMediaDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-agy-budget-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("prepareAgySessionPrompt", () => {
  it("passes prompts within the byte limit verbatim without staging a file", async () => {
    const mediaDir = await makeMediaDir();
    const body = {
      instructions: "Follow workspace rules.",
      input: [{ role: "user", content: "Check multi-display handling." }],
      tools: [{ type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: {} } }]
    };
    const claimed = extractInitialPromptBundle(body);
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult: claimed,
      requestBody: body,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 100_000
    });

    expect(prepared.trimmed).toBe(false);
    expect(prepared.stagedContextPath).toBeNull();
    expect(prepared.promptText).toBe((claimed.content[0] as { type: "text"; text: string }).text);
    expect(await fs.readdir(mediaDir)).toEqual([]);
  });

  it("stages the full prompt and preserves latest turns, active setup, media pointers, and tools when history overflows", async () => {
    const mediaDir = await makeMediaDir();
    const staleSetup = "STALE_INITIAL_SETUP " + "a".repeat(25_000);
    const updatedSetup = "[Current task setup]\n<developer>\nUPDATED_CURRENT_SETUP " + "b".repeat(25_000) + "\n</developer>";
    const oldToolDump = "OLD_SWIFT_FILE_DUMP " + "x".repeat(80_000);
    const recentToolOutput = "RECENT_BUILD_OUTPUT: Build succeeded cleanly.";

    const body = {
      input: [
        { role: "developer", content: staleSetup },
        { role: "user", content: "Turn 1: is the multi display handling good?" },
        { type: "function_call", call_id: "c1", name: "exec", arguments: JSON.stringify({ code: "readFile('a.swift')" }) },
        { type: "function_call_output", call_id: "c1", output: oldToolDump },
        { role: "assistant", content: "Turn 1 answer: currently frames stack in one flat timeline." },
        { role: "user", content: "Turn 2: OK build this design now." },
        { type: "function_call", call_id: "c2", name: "exec", arguments: JSON.stringify({ code: "readFile('b.swift')" }) },
        { type: "function_call_output", call_id: "c2", output: "SECOND_OLD_DUMP " + "y".repeat(80_000) },
        { type: "function_call", call_id: "c3", name: "exec", arguments: JSON.stringify({ code: "swift build" }) },
        { type: "function_call_output", call_id: "c3", output: recentToolOutput },
        { role: "assistant", content: "Turn 2 answer: I implemented multi-display support." },
        { role: "user", content: "Turn 3: bro you did the overhaul, now fix the bugs!" },
        { role: "developer", content: updatedSetup }
      ],
      tools: [
        { type: "function", name: "exec", description: "Run JS", parameters: { type: "object", properties: {} } },
        { type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: {} } }
      ]
    };

    const claimed = extractInitialPromptBundle(body);
    const stagedResult: BridgeMcpToolResult = {
      content: [
        ...claimed.content,
        { type: "text", text: `[Staged image (image/png): ${path.join(mediaDir, "media-001.png")} — call read_file on this path to view it.]` }
      ]
    };
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult,
      requestBody: body,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 60_000
    });

    expect(prepared.trimmed).toBe(true);
    expect(prepared.stagedContextPath).toBe(path.join(mediaDir, "prompt-context-001.md"));
    expect(utf8Bytes(prepared.promptText)).toBeLessThanOrEqual(60_000);

    // Latest user turn, prior user/assistant turns, recent tool output, active setup, media, and tools all survive inline.
    expect(prepared.promptText).toContain("Turn 3: bro you did the overhaul, now fix the bugs!");
    expect(prepared.promptText).toContain("Turn 2: OK build this design now.");
    expect(prepared.promptText).toContain("Turn 2 answer: I implemented multi-display support.");
    expect(prepared.promptText).toContain("Turn 1: is the multi display handling good?");
    expect(prepared.promptText).toContain("RECENT_BUILD_OUTPUT: Build succeeded cleanly.");
    expect(prepared.promptText).toContain("UPDATED_CURRENT_SETUP");
    expect(prepared.promptText).not.toContain("STALE_INITIAL_SETUP");
    expect(prepared.promptText).toContain("### AVAILABLE MEOWBERT TOOLS");
    expect(prepared.promptText).toContain("media-001.png");
    expect(prepared.promptText).toContain(prepared.stagedContextPath!);

    // Full untruncated prompt (including old dumps and stale setup) is safely preserved on disk.
    const stagedOnDisk = await fs.readFile(prepared.stagedContextPath!, "utf8");
    expect(stagedOnDisk).toContain(oldToolDump);
    expect(stagedOnDisk).toContain("STALE_INITIAL_SETUP");
    expect(stagedOnDisk).toContain("Turn 3: bro you did the overhaul, now fix the bugs!");
  });

  it("trims oversized instructions while still reserving room for the latest user request", async () => {
    const mediaDir = await makeMediaDir();
    const body = {
      instructions: "HUGE_INSTRUCTIONS " + "i".repeat(120_000),
      input: [
        { role: "user", content: "CRITICAL_LATEST_USER_REQUEST: fix the crash in TimelineModel.swift" }
      ],
      tools: [
        { type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: {} } }
      ]
    };
    const claimed = extractInitialPromptBundle(body);
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult: claimed,
      requestBody: body,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 40_000
    });

    expect(prepared.trimmed).toBe(true);
    expect(prepared.stagedContextPath).not.toBeNull();
    expect(utf8Bytes(prepared.promptText)).toBeLessThanOrEqual(40_000);
    expect(prepared.promptText).toContain("CRITICAL_LATEST_USER_REQUEST: fix the crash in TimelineModel.swift");
    expect(prepared.promptText).toContain("### AVAILABLE MEOWBERT TOOLS");
    expect(prepared.promptText).toContain(prepared.stagedContextPath!);
  });

  it("handles oversized multi-byte UTF-8 follow-up turns without exceeding maxBytes", async () => {
    const mediaDir = await makeMediaDir();
    const bigCjkLog = "开头标记 " + "日志内容🚀".repeat(15_000) + " 结尾标记";
    const body = {
      input: [
        { role: "user", content: "earlier turn" },
        { role: "user", content: bigCjkLog }
      ],
      tools: []
    };
    const claimed = extractFollowUpPromptBundle(body, 1)!;
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult: claimed,
      requestBody: body,
      previousInputLength: 1,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 20_000
    });

    expect(prepared.trimmed).toBe(true);
    expect(prepared.stagedContextPath).not.toBeNull();
    expect(utf8Bytes(prepared.promptText)).toBeLessThanOrEqual(20_000);
    expect(prepared.promptText).toContain("开头标记");
    expect(prepared.promptText).toContain("结尾标记");
    expect(prepared.promptText).toContain(prepared.stagedContextPath!);
    expect(await fs.readFile(prepared.stagedContextPath!, "utf8")).toContain(bigCjkLog);
  });

  it("falls back to budgeting the full initial prompt when previousInputLength reaches the end of input", async () => {
    const mediaDir = await makeMediaDir();
    const body = {
      instructions: "Follow workspace rules.",
      input: [
        { role: "user", content: "Old context " + "x".repeat(30_000) },
        { role: "user", content: "LATEST_RETRY_REQUEST" }
      ],
      tools: [
        { type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: {} } }
      ]
    };
    const claimed = extractInitialPromptBundle(body);
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult: claimed,
      requestBody: body,
      previousInputLength: body.input.length,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 12_000
    });

    expect(prepared.trimmed).toBe(true);
    expect(utf8Bytes(prepared.promptText)).toBeLessThanOrEqual(12_000);
    expect(prepared.promptText).toContain("[Meowbert Bridge — Strict Proxy Mode]");
    expect(prepared.promptText).toContain("LATEST_RETRY_REQUEST");
    expect(prepared.promptText).toContain("### AVAILABLE MEOWBERT TOOLS");
  });

  it("drops older non-tool turns before raw slicing when many omission markers overflow the reserve", async () => {
    const mediaDir = await makeMediaDir();
    const input: unknown[] = [];
    for (let i = 0; i < 30; i += 1) {
      input.push({ role: "user", content: `Turn ${i}: short question` });
      input.push({ type: "function_call", call_id: `c${i}`, name: "exec", arguments: "{}" });
      input.push({ type: "function_call_output", call_id: `c${i}`, output: "BIG_TOOL_" + "z".repeat(10_000) });
      input.push({ role: "assistant", content: `Turn ${i}: short answer` });
    }
    input.push({ role: "user", content: "FINAL_USER_REQUEST_MUST_SURVIVE" });
    const body = {
      instructions: "Core instructions.",
      input,
      tools: [
        { type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: {} } }
      ]
    };
    const claimed = extractInitialPromptBundle(body);
    let seq = 0;

    const prepared = await prepareAgySessionPrompt({
      stagedResult: claimed,
      requestBody: body,
      mediaDir,
      nextFileIndex: () => ++seq,
      maxBytes: 8_000
    });

    expect(prepared.trimmed).toBe(true);
    expect(utf8Bytes(prepared.promptText)).toBeLessThanOrEqual(8_000);
    expect(prepared.promptText).toContain("FINAL_USER_REQUEST_MUST_SURVIVE");
    expect(prepared.promptText).toContain("### AVAILABLE MEOWBERT TOOLS");
    expect(prepared.promptText).not.toContain("prompt trimmed to fit ACP inline limit");
  });
});
