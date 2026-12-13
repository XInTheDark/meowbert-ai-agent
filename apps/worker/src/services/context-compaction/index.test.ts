import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResponseInputItem } from "openai/resources/responses/responses";

vi.mock("../agent-db/index.js", () => ({
  appendMessage: vi.fn(async () => "compaction-marker-1")
}));

vi.mock("../runtime/events.js", () => ({
  emitTaskEvent: vi.fn(async () => {}),
  publishTaskEvent: vi.fn(async () => {})
}));

vi.mock("@meowbert/run-executor/lib/openai-tool-output", () => ({
  extractObjectWithToolCall: vi.fn(async () => ({
    ok: false,
    error: "summary model rejected the reduced compaction input"
  }))
}));

vi.mock("@meowbert/run-executor/context-compaction/native", () => ({
  compactWithNativeBackend: vi.fn()
}));

import { appendMessage } from "../agent-db/index.js";
import { createTestCompactionRuntime } from "../run-host/test-run-environment.test-fixtures.js";
import { extractObjectWithToolCall } from "@meowbert/run-executor/lib/openai-tool-output";
import {
  estimateContextTokens,
  normalizeCompactionLiveTailStartIndex,
  prepareCompactedItems,
  prepareConversationHistoryChunksForCompaction,
  selectCompactionLiveTailItems
} from "@meowbert/run-executor/context-compaction/index";
import { stringifyContextEstimateValue } from "@meowbert/run-executor/context-compaction/token-estimation";

function createPngDataUrl(width: number, height: number): string {
  const header = Buffer.alloc(24);
  Buffer.from("89504e470d0a1a0a", "hex").copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "ascii");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return `data:image/png;base64,${header.toString("base64")}`;
}

function buildImageInputItem(input: { imageUrl: string; detail?: "low" | "high" | "auto" }): ResponseInputItem {
  return {
    role: "user",
    content: [
      {
        type: "input_image",
        detail: input.detail ?? "high",
        image_url: input.imageUrl
      }
    ]
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(extractObjectWithToolCall).mockResolvedValue({
    ok: false,
    error: "summary model rejected the reduced compaction input"
  });
});

describe("estimateContextTokens file handling", () => {
  it("does not estimate PDF tokens from base64 file bytes", () => {
    const pdfPayload = "JVBERi0xLjQK".repeat(20_000);
    const fileItem: ResponseInputItem = {
      role: "user",
      content: [
        {
          type: "input_file",
          file_data: `data:application/pdf;base64,${pdfPayload}`,
          filename: "large-pages-1-50.pdf"
        }
      ]
    };

    const estimated = estimateContextTokens("", [fileItem], "gpt-5");

    expect(estimated).toBe(24);
  });

  it("skips file token estimates even when lightweight metadata is present", () => {
    const fileItem: ResponseInputItem = {
      role: "user",
      content: [
        {
          type: "input_file",
          file_id: "file_123",
          file_url: "https://example.com/files/report.pdf",
          filename: "report.pdf"
        }
      ]
    };

    const estimated = estimateContextTokens("", [fileItem], "gpt-5");

    expect(estimated).toBe(24);
  });

  it("serializes inline PDF attachments without embedding the file bytes", () => {
    const pdfPayload = "JVBERi0xLjQK".repeat(20_000);

    const serialized = stringifyContextEstimateValue({
      type: "input_file",
      file_data: `data:application/pdf;base64,${pdfPayload}`,
      filename: "large-pages-1-50.pdf"
    });

    expect(serialized).toContain("[input_file]");
    expect(serialized).toContain("filename=large-pages-1-50.pdf");
    expect(serialized).not.toContain("JVBERi0xLjQKJVBERi0xLjQK");
    expect(serialized).not.toContain("base64");
  });
});

describe("estimateContextTokens image handling", () => {
  it("uses o4-mini patch pricing instead of data-url text length", () => {
    const imageItem = buildImageInputItem({
      imageUrl: createPngDataUrl(1024, 1024),
      detail: "high"
    });

    const estimated = estimateContextTokens("", [imageItem], "o4-mini");

    // system overhead 16 + item overhead 8 + image cost ceil(1024 patches * 1.72) = 1762
    expect(estimated).toBe(1786);
  });

  it("caps o4-mini image token estimates at the documented patch ceiling", () => {
    const imageItem = buildImageInputItem({
      imageUrl: createPngDataUrl(4096, 4096),
      detail: "high"
    });

    const estimated = estimateContextTokens("", [imageItem], "o4-mini");

    // system overhead 16 + item overhead 8 + image cost ceil(1536 patches * 1.72) = 2642
    expect(estimated).toBe(2666);
  });

  it("applies low and high detail pricing for gpt-4o images", () => {
    const imageUrl = createPngDataUrl(1024, 1024);
    const lowDetail = estimateContextTokens("", [buildImageInputItem({ imageUrl, detail: "low" })], "gpt-4o");
    const highDetail = estimateContextTokens("", [buildImageInputItem({ imageUrl, detail: "high" })], "gpt-4o");

    // low detail: 85 image tokens, high detail: 85 + 4 tiles * 170 = 765
    expect(lowDetail).toBe(109);
    expect(highDetail).toBe(789);
    expect(highDetail).toBeGreaterThan(lowDetail);
  });

  it("serializes inline images without embedding the data url", () => {
    const serialized = stringifyContextEstimateValue({
      type: "input_image",
      detail: "high",
      image_url: createPngDataUrl(1024, 1024)
    });

    expect(serialized).toContain("[input_image]");
    expect(serialized).toContain("detail=high");
    expect(serialized).toContain("size=1024x1024");
    expect(serialized).toContain("source=inline_data_url");
    expect(serialized).not.toContain("base64");
  });
});

describe("selectCompactionLiveTailItems", () => {
  it("expands the tail to preserve a function call with its output", () => {
    const items: ResponseInputItem[] = [
      { role: "user", content: "start" },
      { type: "function_call", call_id: "call_1", name: "demo_tool", arguments: "{}" } as ResponseInputItem,
      { type: "function_call_output", call_id: "call_1", output: "{\"ok\":true}" } as ResponseInputItem,
      { role: "assistant", content: "done" }
    ];

    const tail = selectCompactionLiveTailItems(items, 2);

    expect(tail).toEqual([
      { type: "function_call", call_id: "call_1", name: "demo_tool", arguments: "{}" },
      { type: "function_call_output", call_id: "call_1", output: "{\"ok\":true}" },
      { role: "assistant", content: "done" }
    ]);
  });

  it("keeps function_call_output entries when the matching function_call is retained", () => {
    const items: ResponseInputItem[] = [
      { role: "user", content: "start" },
      { type: "function_call", call_id: "call_1", name: "demo_tool", arguments: "{}" } as ResponseInputItem,
      { type: "function_call_output", call_id: "call_1", output: "{\"ok\":true}" } as ResponseInputItem,
      { role: "assistant", content: "done" }
    ];

    const tail = selectCompactionLiveTailItems(items, 3);

    expect(tail).toEqual([
      { type: "function_call", call_id: "call_1", name: "demo_tool", arguments: "{}" },
      { type: "function_call_output", call_id: "call_1", output: "{\"ok\":true}" },
      { role: "assistant", content: "done" }
    ]);
  });

  it("preserves custom-tool and apply-patch call/output pairs", () => {
    const items = [
      { type: "custom_tool_call", call_id: "custom_1", name: "shell", input: "pwd" },
      { type: "custom_tool_call_output", call_id: "custom_1", output: "/workspace" },
      { type: "apply_patch_call", call_id: "patch_1", patch: "*** Begin Patch" },
      { type: "apply_patch_call_output", call_id: "patch_1", status: "completed", output: "Done" },
      { role: "assistant", content: "done" }
    ] as unknown as ResponseInputItem[];

    expect(selectCompactionLiveTailItems(items, 2)).toEqual(items.slice(2));
    expect(selectCompactionLiveTailItems(items, 4)).toEqual(items);
  });

  it("keeps reasoning items attached to a retained tool call", () => {
    const items = [
      { role: "user", content: "start" },
      { type: "reasoning", summary: [{ type: "summary_text", text: "plan" }] },
      { type: "function_call", call_id: "call_1", name: "demo_tool", arguments: "{}" },
      { type: "function_call_output", call_id: "call_1", output: "done" },
      { role: "assistant", content: "finished" }
    ] as ResponseInputItem[];

    expect(selectCompactionLiveTailItems(items, 2)).toEqual(items.slice(1));
  });
});

describe("prepareConversationHistoryChunksForCompaction", () => {
  it("summarizes every source item across bounded chunks instead of dropping the oldest items", () => {
    const items: ResponseInputItem[] = Array.from({ length: 12 }, (_, index) => ({
      role: "user",
      content: `unique-item-${index + 1} ${"x".repeat(3_000)}`
    }));

    const chunks = prepareConversationHistoryChunksForCompaction({
      conversationItems: items,
      compactionModel: "gpt-test",
      maxContextTokens: 2_000
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.omittedItemCount === 0)).toBe(true);
    const serialized = chunks.map((chunk) => chunk.conversationHistory).join("\n");
    for (let index = 1; index <= items.length; index += 1) {
      expect(serialized).toContain(`unique-item-${index} `);
    }
  });

  it("splits an oversized item into bounded fragments without losing its ending", () => {
    const content = `START-${"x".repeat(40_000)}-END`;
    const chunks = prepareConversationHistoryChunksForCompaction({
      conversationItems: [{ role: "user", content }],
      compactionModel: "gpt-test",
      maxContextTokens: 4_000
    });

    const serialized = chunks.map((chunk) => chunk.conversationHistory).join("\n");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.itemCharLimit <= 16_000)).toBe(true);
    expect(serialized).toContain("START-");
    expect(serialized).toContain("-END");
    expect(serialized).not.toContain("...[truncated");
  });
});

describe("normalizeCompactionLiveTailStartIndex", () => {
  it("clamps invalid model indexes to a two-to-thirty-two-item raw tail", () => {
    expect(normalizeCompactionLiveTailStartIndex({ requestedStartIndex: -100, sourceItemCount: 100 })).toBe(69);
    expect(normalizeCompactionLiveTailStartIndex({ requestedStartIndex: 500, sourceItemCount: 100 })).toBe(99);
    expect(normalizeCompactionLiveTailStartIndex({ requestedStartIndex: Number.NaN, sourceItemCount: 100 })).toBe(99);
    expect(normalizeCompactionLiveTailStartIndex({ requestedStartIndex: 1, sourceItemCount: 6 })).toBe(1);
  });
});

describe("prepareCompactedItems", () => {
  it("summarizes a single conversation item", async () => {
    vi.mocked(extractObjectWithToolCall).mockResolvedValueOnce({
      ok: true,
      value: {
        summary_markdown: "Single-item summary.",
        live_tail_start_index: 1
      }
    });

    const nextItems = await prepareCompactedItems({
      ...createTestCompactionRuntime({ apiKey: "test", baseUrl: "https://example.com/v1" }, "task-single-item"),
      taskId: "task-single-item",
      step: 1,
      model: "gpt-test",
      maxContextTokens: 100_000,
      systemPrompt: "system",
      conversationItems: [{ role: "user", content: "Only message" }]
    });

    expect(nextItems.length).toBeGreaterThan(0);
    expect(extractObjectWithToolCall).toHaveBeenCalledOnce();
    expect(appendMessage).not.toHaveBeenCalled();
  });

  it("summarizes every chunk when the source exceeds one compaction request", async () => {
    const sourceItems: ResponseInputItem[] = Array.from({ length: 12 }, (_, index) => ({
      role: "user",
      content: `source-${index + 1} ${"x".repeat(3_000)}`
    }));
    const expectedChunks = prepareConversationHistoryChunksForCompaction({
      conversationItems: sourceItems,
      compactionModel: "gpt-test",
      maxContextTokens: 2_000
    });
    let summaryIndex = 0;
    vi.mocked(extractObjectWithToolCall).mockImplementation(async () => {
      summaryIndex += 1;
      return {
        ok: true,
        value: {
          summary_markdown: `Summary ${summaryIndex}`,
          live_tail_start_index: 11
        }
      };
    });

    const nextItems = await prepareCompactedItems({
      ...createTestCompactionRuntime({ apiKey: "test", baseUrl: "https://example.com/v1" }, "task-chunks"),
      taskId: "task-chunks",
      step: 4,
      model: "gpt-test",
      maxContextTokens: 2_000,
      systemPrompt: "system",
      conversationItems: [...sourceItems]
    });

    expect(extractObjectWithToolCall).toHaveBeenCalledTimes(expectedChunks.length);
    expect(nextItems.slice(-2)).toEqual(sourceItems.slice(-2));
    expect(appendMessage).not.toHaveBeenCalled();
  });
});
