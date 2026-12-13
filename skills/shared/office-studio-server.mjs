import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { convertOfficeDocumentToPdf } from "./office-utils.mjs";
import { resolveTaskScopedUserPath } from "./task-path-utils.mjs";
import { fetchTemplateToPath, searchTemplateCatalog } from "./template-utils.mjs";
import { VISUAL_KIND_KEYS, writeBusinessSvg } from "./visual-utils.mjs";

// What the DOCX and PPTX studio servers share: file access inside the task, the JSON tool result,
// template parsing helpers, and the tools whose only difference is the file format.

export const TEXT_REPLACEMENT_SCHEMA = z.object({
  find: z.string().min(1).describe("Literal text to find."),
  replace: z.string().describe("Replacement text."),
  replace_all: z.boolean().nullable().optional().describe("Replace every matching occurrence, default true."),
  ignore_case: z.boolean().nullable().optional().describe("Perform a case-insensitive match.")
});

export const VISUAL_ITEM_SCHEMA = z.union([
  z.string().min(1),
  z.object({
    label: z.string().min(1).nullable().optional(),
    title: z.string().min(1).nullable().optional(),
    body: z.string().min(1).nullable().optional(),
    value: z.string().min(1).nullable().optional()
  })
]);

export function resolveUserPath(inputPath) {
  return resolveTaskScopedUserPath(inputPath);
}

export async function readBinaryFile(inputPath) {
  const absolutePath = resolveUserPath(inputPath);
  return { absolutePath, data: await fs.readFile(absolutePath) };
}

export async function writeBinaryFile(outputPath, data) {
  const absolutePath = resolveUserPath(outputPath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, data);
  return absolutePath;
}

export function jsonToolResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseJsonPayload(payloadText, fieldName) {
  try {
    return JSON.parse(payloadText);
  } catch {
    throw new Error(`${fieldName} must be valid JSON.`);
  }
}

export function summarizeTemplateData(data) {
  if (Array.isArray(data)) {
    return { kind: "array", top_level_keys: [], item_count: data.length };
  }
  if (data && typeof data === "object") {
    return { kind: "object", top_level_keys: Object.keys(data).sort(), item_count: null };
  }
  return { kind: typeof data, top_level_keys: [], item_count: null };
}

function describeTemplateErrorEntry(entry) {
  if (!entry || typeof entry !== "object") {
    return null;
  }
  const explanation = entry.properties?.explanation;
  const id = entry.properties?.id;
  if (typeof explanation === "string" && typeof id === "string") {
    return `${id}: ${explanation}`;
  }
  return typeof explanation === "string" ? explanation : null;
}

/** A docxtemplater error message with the per-tag explanations it carries. */
export function safeDocxtemplaterError(error) {
  if (!error || typeof error !== "object") {
    return "Unknown template error";
  }
  const message = error instanceof Error ? error.message : String(error);
  const properties = "properties" in error ? error.properties : null;
  if (properties && typeof properties === "object" && Array.isArray(properties.errors)) {
    const details = properties.errors.map(describeTemplateErrorEntry).filter(Boolean);
    if (details.length > 0) {
      return `${message}. ${details.join(" | ")}`;
    }
  }
  return message;
}

/**
 * Registers `<prefix>_find_templates` and `<prefix>_get_template` for one format family,
 * for example `{ prefix: "docx", extensions: ["docx", "dotx"] }`.
 */
export function registerTemplateTools(server, { prefix, extensions }) {
  const label = extensions.map((extension) => extension.toUpperCase()).join("/");
  const dotted = extensions.map((extension) => `.${extension}`);

  server.tool(
    `${prefix}_find_templates`,
    `Search the web for ${label} templates that can be downloaded and reused.`,
    {
      query: z.string().min(1).describe("Search phrase describing the template you want."),
      limit: z.number().int().positive().max(10).nullable().optional().describe("Maximum number of results to return.")
    },
    async ({ query, limit }) => {
      const search = await searchTemplateCatalog({ query, extensions, limit: limit ?? 5 });
      return jsonToolResult({ ok: true, ...search, supported_extensions: dotted });
    }
  );

  server.tool(
    `${prefix}_get_template`,
    `Download a ${label} template from a direct link or from a web page that exposes template files.`,
    {
      url: z.string().url().describe("Direct file URL or template page URL."),
      output_path: z.string().min(1).describe("Destination path for the downloaded template."),
      allow_page_link_discovery: z.boolean().nullable().optional().describe(`When true, scan HTML pages for ${dotted.join("/")} links.`)
    },
    async ({ url, output_path, allow_page_link_discovery }) => {
      const downloaded = await fetchTemplateToPath({
        url,
        outputPath: output_path,
        extensions,
        allowPageLinkDiscovery: allow_page_link_discovery ?? true
      });
      return jsonToolResult({
        ok: true,
        output_path: downloaded.outputPath,
        source_url: downloaded.sourceUrl,
        final_url: downloaded.finalUrl,
        filename: downloaded.filename,
        content_type: downloaded.contentType,
        discovered_links: downloaded.discoveredLinks
      });
    }
  );
}

/** Registers the literal find/replace tool; `replaceText(buffer, replacements)` does the format's edit. */
export function registerReplaceTextTool(server, options) {
  server.tool(
    options.name,
    options.description,
    {
      source_path: z.string().min(1).describe(`Path to the source ${options.extension} file.`),
      output_path: z.string().min(1).describe(`Path for the edited ${options.extension} output.`),
      replacements: z.array(TEXT_REPLACEMENT_SCHEMA).min(1).describe(options.replacementsDescription)
    },
    async ({ source_path, output_path, replacements }) => {
      const { absolutePath: absoluteSourcePath, data: sourceBuffer } = await readBinaryFile(source_path);
      const edited = options.replaceText(sourceBuffer, replacements);
      const absoluteOutputPath = await writeBinaryFile(output_path, edited.buffer);
      return jsonToolResult({
        ok: true,
        source_path: absoluteSourcePath,
        output_path: absoluteOutputPath,
        replacement_count: edited.replacementCount,
        changed_parts: edited.changedParts
      });
    }
  );
}

/** Registers the PDF export tool; `unit` names what a page is in this format ("page" or "slide"). */
export function registerRenderPdfTool(server, options) {
  server.tool(
    options.name,
    options.description,
    {
      source_path: z.string().min(1).describe(`Path to the source ${options.sourceExtensions} file.`),
      output_path: z.string().min(1).describe("Destination path for the rendered .pdf file."),
      start_page: z.number().int().positive().nullable().optional().describe(`Optional first ${options.unit} number to export.`),
      end_page: z.number().int().positive().nullable().optional().describe(`Optional last ${options.unit} number to export.`)
    },
    async ({ source_path, output_path, start_page, end_page }) => {
      const rendered = await convertOfficeDocumentToPdf({
        inputPath: source_path,
        outputPath: output_path,
        exportFilter: options.exportFilter,
        startPage: start_page,
        endPage: end_page
      });
      return jsonToolResult({
        ok: true,
        source_path: rendered.inputPath,
        output_path: rendered.outputPath,
        export_filter: rendered.exportFilter,
        page_range: rendered.pageRange
      });
    }
  );
}

/** Registers the SVG visual tool, drawn in the colours of one of the studio's style presets. */
export function registerDrawSvgTool(server, options) {
  const presetKeys = Object.keys(options.presets);
  server.tool(
    options.name,
    options.description,
    {
      output_path: z.string().min(1).describe("Destination path for generated .svg file."),
      style_preset: z.enum(presetKeys).nullable().optional().describe("Optional palette preset used for the SVG."),
      kind: z.enum(VISUAL_KIND_KEYS).describe("Visual layout to render."),
      title: z.string().min(1).describe(`${options.noun} title.`),
      subtitle: z.string().min(1).nullable().optional().describe(options.subtitleDescription),
      footer: z.string().min(1).nullable().optional().describe("Optional footer or source note."),
      width: z.number().int().positive().nullable().optional().describe(`Optional SVG width, default ${options.defaultWidth}.`),
      height: z.number().int().positive().nullable().optional().describe(`Optional SVG height, default ${options.defaultHeight}.`),
      items: z.array(VISUAL_ITEM_SCHEMA).min(1).describe(`Structured items shown inside the ${options.noun.toLowerCase()}.`)
    },
    async ({ output_path, style_preset, kind, title, subtitle, footer, width, height, items }) => {
      const presetKey = style_preset ?? presetKeys[0];
      const written = await writeBusinessSvg(output_path, {
        kind,
        title,
        subtitle: subtitle ?? "",
        footer: footer ?? "",
        width: width ?? options.defaultWidth,
        height: height ?? options.defaultHeight,
        items,
        theme: options.themeForPreset(options.presets[presetKey])
      });
      return jsonToolResult({
        ok: true,
        output_path: written.outputPath,
        kind: written.kind,
        style_preset: presetKey,
        width: written.width,
        height: written.height,
        item_count: items.length
      });
    }
  );
}

export function createOfficeStudioServer(name, version) {
  return new McpServer({ name, version });
}

export function startOfficeStudioServer(server) {
  server.connect(new StdioServerTransport()).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
