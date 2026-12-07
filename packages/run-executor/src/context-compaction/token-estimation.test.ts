import { describe, expect, it } from "vitest";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import { cachedImageDimensionCountForTests, estimateContextTokens } from "./token-estimation.js";

// A 1x1 PNG whose IDAT bytes differ per index, so every image has a distinct data URL.
function distinctPngDataUrl(index: number): string {
  const header = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
  const filler = Buffer.alloc(64, index % 256);
  filler.writeUInt32BE(index, 0);
  return `data:image/png;base64,${Buffer.concat([header, Buffer.alloc(4), filler]).toString("base64")}`;
}

function screenshotItem(index: number): ResponseInputItem {
  return {
    role: "user",
    content: [{ type: "input_image", image_url: distinctPngDataUrl(index), detail: "high" }]
  } as ResponseInputItem;
}

describe("estimateContextTokens image cache", () => {
  it("stays bounded across many distinct images", () => {
    for (let batch = 0; batch < 10; batch += 1) {
      const items = Array.from({ length: 100 }, (_, index) => screenshotItem(batch * 100 + index));
      expect(estimateContextTokens("", items, "gpt-5")).toBeGreaterThan(0);
    }

    expect(cachedImageDimensionCountForTests()).toBeLessThanOrEqual(128);
  });

  it("gives the same estimate when an image is seen again", () => {
    const items = [screenshotItem(5_000)];
    const first = estimateContextTokens("", items, "gpt-5");
    expect(estimateContextTokens("", items, "gpt-5")).toBe(first);
  });
});

describe("estimateContextTokens per-item reuse", () => {
  it("re-estimates a remembered item when the model's image rates differ", () => {
    const items = [screenshotItem(6_000)];
    const patchModel = estimateContextTokens("", items, "gpt-5-mini");
    const tileModel = estimateContextTokens("", items, "gpt-4o");
    expect(tileModel).not.toBe(patchModel);
    expect(estimateContextTokens("", items, "gpt-5-mini")).toBe(patchModel);
  });

  it("counts a new item appended to a history it has already estimated", () => {
    const items: ResponseInputItem[] = [{ role: "user", content: "a".repeat(600) } as ResponseInputItem];
    const before = estimateContextTokens("", items, "gpt-5");
    items.push({ type: "function_call_output", call_id: "c1", output: "b".repeat(6_000) } as ResponseInputItem);
    expect(estimateContextTokens("", items, "gpt-5")).toBeGreaterThan(before + 900);
  });
});
