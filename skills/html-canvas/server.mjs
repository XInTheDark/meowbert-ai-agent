import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { exportHtmlCanvasDocument } from "../shared/html-canvas-export.mjs";
import {
  HTML_CANVAS_PAGE_SELECTOR,
  listHtmlCanvasTemplates,
  listHtmlCanvasVendorLibs,
  renderHtmlCanvasDocument,
  scaffoldHtmlCanvasTemplate
} from "../shared/html-canvas-utils.mjs";

function asToolResult(payload) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2)
      }
    ]
  };
}

const server = new McpServer({
  name: "html-canvas",
  version: "1.0.0"
});

server.tool(
  "html_canvas_scaffold",
  "Copy a bundled starter: slide-deck for 1920x1080 presentations, document for flowing or composed documents, report-pages for explicit A4 pages. Optionally copies bundled offline vendor libs (echarts, lucide) beside the HTML.",
  {
    template: z.enum(["document", "slide-deck", "report-pages", "prototype", "animation"]).describe("Starter template to copy."),
    output_path: z
      .string()
      .min(1)
      .describe("Destination path for the generated HTML file. Relative paths resolve from the agent's current working directory."),
    title: z.string().min(1).nullable().optional().describe("Optional title placeholder."),
    subtitle: z.string().min(1).nullable().optional().describe("Optional subtitle placeholder."),
    vendor: z
      .array(z.enum(["echarts", "lucide"]))
      .nullable()
      .optional()
      .describe("Optional bundled offline libraries to copy beside the HTML (echarts for SVG charts, lucide for icons).")
  },
  async ({ template, output_path, title, subtitle, vendor }) => {
    const result = await scaffoldHtmlCanvasTemplate({
      template,
      outputPath: output_path,
      title,
      subtitle,
      vendor: vendor ?? []
    });
    return asToolResult({
      ...result,
      available_templates: listHtmlCanvasTemplates(),
      available_vendor_libs: listHtmlCanvasVendorLibs()
    });
  }
);

server.tool(
  "html_canvas_render",
  "Render an HTML document, or a directory of HTML files, to preview PNGs, a multi-page contact-sheet.png, a preview index, visual/layout audit diagnostics (text collisions, clipped inner containers, small slide text, empty-box voids, density, fallback fonts), and an optional PDF using bundled Playwright Chromium.",
  {
    input_path: z
      .string()
      .min(1)
      .describe("Path to the HTML entrypoint, or a directory of `.html` / `.htm` files. Relative paths resolve from the agent's current working directory."),
    output_dir: z
      .string()
      .min(1)
      .describe("Directory where previews and reports should be written. Relative paths resolve from the agent's current working directory."),
    layout: z
      .enum(["slides", "pages", "single"])
      .nullable()
      .optional()
      .describe("How to interpret the document when capturing previews. Directory inputs still render one HTML file as one page, using this layout's viewport."),
    orientation: z
      .enum(["portrait", "landscape"])
      .nullable()
      .optional()
      .describe("Optional default viewport orientation. Useful for forcing landscape page rendering, especially for directory-based slide decks."),
    page_selector: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(`Selector for page wrappers. Defaults to ${HTML_CANVAS_PAGE_SELECTOR}. Ignored for directory inputs.`),
    viewport_width: z.number().int().positive().nullable().optional().describe("Optional viewport width override."),
    viewport_height: z.number().int().positive().nullable().optional().describe("Optional viewport height override."),
    wait_for_selector: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe("Optional selector that must appear before capture begins."),
    create_pdf: z.boolean().nullable().optional().describe("Whether to export a PDF alongside previews."),
    pdf_file_name: z.string().min(1).nullable().optional().describe("Optional output PDF filename."),
    timeout_ms: z.number().int().positive().nullable().optional().describe("Render timeout in milliseconds.")
  },
  async ({
    input_path,
    output_dir,
    layout,
    orientation,
    page_selector,
    viewport_width,
    viewport_height,
    wait_for_selector,
    create_pdf,
    pdf_file_name,
    timeout_ms
  }) => {
    const result = await renderHtmlCanvasDocument({
      inputPath: input_path,
      outputDir: output_dir,
      layout: layout ?? "slides",
      orientation: orientation ?? null,
      pageSelector: page_selector ?? HTML_CANVAS_PAGE_SELECTOR,
      viewportWidth: viewport_width ?? null,
      viewportHeight: viewport_height ?? null,
      waitForSelector: wait_for_selector ?? null,
      createPdf: create_pdf ?? false,
      pdfFileName: pdf_file_name ?? "document.pdf",
      timeoutMs: timeout_ms ?? 30_000
    });
    return asToolResult(result);
  }
);

const transport = new StdioServerTransport();
server.tool(
  "html_canvas_export_html",
  "Export static HTML to one standalone HTML file by inlining local CSS, classic scripts, images and fonts. Bundle module scripts first; copy external assets into the document folder.",
  { input_path: z.string().min(1), output_path: z.string().min(1) },
  async ({ input_path, output_path }) => asToolResult(await exportHtmlCanvasDocument({ inputPath: input_path, outputPath: output_path }))
);
await server.connect(transport);
