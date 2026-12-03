import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stageAgyBridgeMedia } from "./agy-media-staging.js";

const SAMPLE_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+pW5QAAAAASUVORK5CYII=";
const SAMPLE_PDF_BASE64 = Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64");

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("stageAgyBridgeMedia", () => {
  it("leaves text-only MCP results untouched without touching disk", async () => {
    const mediaDir = path.join(os.tmpdir(), `meowbert-no-media-${Date.now()}`);
    const input = { content: [{ type: "text" as const, text: "{\"ok\":true}" }] };
    let seq = 0;

    const result = await stageAgyBridgeMedia(mediaDir, input, () => ++seq);

    expect(result).toBe(input);
    expect(seq).toBe(0);
    await expect(fs.stat(mediaDir)).rejects.toThrow();
  });

  it("writes inline image and PDF blocks to mediaDir and returns readable file paths", async () => {
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-media-stage-"));
    tempDirs.push(mediaDir);
    let seq = 0;

    const result = await stageAgyBridgeMedia(
      mediaDir,
      {
        content: [
          { type: "text", text: "{\"shown_files\":[\"/task/chart.png\"]}" },
          { type: "image", mimeType: "image/png", data: SAMPLE_PNG_BASE64 },
          {
            type: "resource",
            resource: {
              uri: "file:///attachments/report%20final.pdf",
              mimeType: "application/pdf",
              blob: SAMPLE_PDF_BASE64
            }
          }
        ]
      },
      () => ++seq
    );

    expect(result.content).toHaveLength(3);
    expect(result.content.every((block) => block.type === "text")).toBe(true);

    const pngPath = path.join(mediaDir, "media-001.png");
    const pdfPath = path.join(mediaDir, "media-002-report_final.pdf");
    expect((result.content[1] as { type: "text"; text: string }).text).toContain(pngPath);
    expect((result.content[2] as { type: "text"; text: string }).text).toContain(pdfPath);

    const pngBytes = await fs.readFile(pngPath);
    expect(pngBytes.equals(Buffer.from(SAMPLE_PNG_BASE64, "base64"))).toBe(true);

    const pdfBytes = await fs.readFile(pdfPath);
    expect(pdfBytes.equals(Buffer.from(SAMPLE_PDF_BASE64, "base64"))).toBe(true);
  });
});
