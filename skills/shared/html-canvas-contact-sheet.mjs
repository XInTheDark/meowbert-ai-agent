import fs from "node:fs/promises";
import path from "node:path";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isValidPngBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= PNG_MAGIC.length
    && buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function chooseColumnCount(itemCount) {
  if (itemCount <= 2) return 2;
  if (itemCount <= 9) return 3;
  return 4;
}

function buildContactSheetHtml(entries, columns) {
  const tiles = entries
    .map((entry, index) => `
      <figure class="tile">
        <div class="frame"><img src="${entry.dataUri}" alt="${escapeHtml(entry.label)}"></div>
        <figcaption><span class="num">${String(index + 1).padStart(2, "0")}</span><span class="lbl">${escapeHtml(entry.label)}</span></figcaption>
      </figure>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px;
      background: #141517;
      color: #e5e7eb;
      font-family: "Inter", "Noto Sans", system-ui, sans-serif;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin: 0 0 24px;
      padding-bottom: 12px;
      border-bottom: 1px solid #2a2d33;
      font-size: 14px;
      color: #9ca3af;
    }
    header strong { color: #f3f4f6; font-weight: 600; }
    main {
      display: grid;
      grid-template-columns: repeat(${columns}, minmax(0, 1fr));
      gap: 24px;
    }
    .tile { margin: 0; display: flex; flex-direction: column; gap: 8px; }
    .frame {
      background: #0b0c0e;
      border: 1px solid #2f333b;
      border-radius: 4px;
      overflow: hidden;
    }
    img { display: block; width: 100%; height: auto; }
    figcaption {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      color: #9ca3af;
    }
    .num {
      font-family: "JetBrains Mono", monospace;
      font-weight: 600;
      color: #f3f4f6;
    }
    .lbl {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <header>
    <strong>Contact Sheet</strong>
    <span>${entries.length} pages · review pacing, visual variety, density, and alignment across the set</span>
  </header>
  <main>${tiles}</main>
</body>
</html>`;
}

/**
 * Composes rendered page PNGs into a single grid image (`contact-sheet.png`) using Playwright.
 * Returns null if fewer than 2 valid PNGs exist so single-page renders and mocked tests stay clean.
 */
export async function generateHtmlCanvasContactSheet({ context, previewItems, outputDir, timeoutMs = 30_000 }) {
  if (!Array.isArray(previewItems) || previewItems.length < 2) {
    return null;
  }

  const entries = [];
  for (const item of previewItems) {
    const buffer = await fs.readFile(item.previewPath).catch(() => null);
    if (!isValidPngBuffer(buffer)) {
      return null;
    }
    entries.push({
      label: item.label,
      dataUri: `data:image/png;base64,${buffer.toString("base64")}`
    });
  }

  const columns = chooseColumnCount(entries.length);
  const sheetWidth = columns === 4 ? 2240 : columns === 3 ? 1920 : 1600;
  const outputPath = path.join(outputDir, "contact-sheet.png");
  const page = await context.newPage();

  try {
    await page.setViewportSize?.({ width: sheetWidth, height: 1080 });
    await page.setContent?.(buildContactSheetHtml(entries, columns), { waitUntil: "load", timeout: timeoutMs });
    await page.screenshot({ path: outputPath, fullPage: true });
    return outputPath;
  } catch {
    return null;
  } finally {
    await page.close();
  }
}
