# Canvas

Use Canvas for browser-rendered visual artifacts: slide decks, interactive explanations, charts, prototypes, dashboards, designed documents, and multi-page sites. Treat each medium as its own craft—a slide deck is not a shrunk report, and a report is not a web page.

The HTML source is the editable source of truth. PNG previews, `contact-sheet.png`, and PDFs are derived from it.

## Choose the format

- **Slide decks:** Use Canvas (`<meowbert-deck>` at `1920×1080`) for visual decks and PDF exports. Keep native `.pptx` only when the user specifically needs an editable PowerPoint file.
- **PDF-only reports, proposals, guides, and handouts:** Prefer `typst` (`enable_skill` → `typst`). Use Canvas when the user asks for HTML/Canvas, interactive output, or custom visual page compositions.
- **Editable Office documents:** Prefer Word (`docx-studio` or `openai-doc`).

Always preserve the user's explicit format choice and useful existing source.

## Read the medium guide before building

Before authoring a new artifact or substantially restyling one, read the matching guide in `/app/skills/html-canvas/guides/`:

- **Slide decks & presentations:** `/app/skills/html-canvas/guides/slides.md`
- **Charts, tables & diagrams:** `/app/skills/html-canvas/guides/charts-and-diagrams.md`
- **Designed multi-page documents & handouts:** `/app/skills/html-canvas/guides/documents.md`
- **Web pages, dashboards, prototypes & interactive pieces:** `/app/skills/html-canvas/guides/web-and-apps.md`

When the user supplies a brand or design-system folder, read `/app/skills/html-canvas/design-systems.md` and follow its tokens and examples before inventing new styling. For starter details and standalone HTML export, see `/app/skills/html-canvas/starters.md`.

## Core visual standards (always apply)

1. **Hierarchy from layout and type, not boxes.** Establish grouping with whitespace, alignment, scale contrast, and occasional hairline rules before reaching for borders or filled cards. Never wrap every section in rounded bordered cards, never stack cards inside cards, and never stretch a bordered box (`flex: 1` / `1fr`) when its content leaves large empty voids at the bottom.
2. **Real bundled typography.** Never rely on unbundled CDN fonts or legacy fallbacks (`Liberation`, `DejaVu`, `WenQuanYi`). The sandbox bundles offline fonts for both Latin and CJK:
   - **Latin sans:** `Inter`, `Source Sans 3`, `Lato`, `Atkinson Hyperlegible`, `Noto Sans`
   - **Latin serif & slab:** `Vollkorn`, `EB Garamond`, `Roboto Slab`, `Noto Serif`
   - **Monospace:** `JetBrains Mono`
   - **CJK:** `Noto Sans CJK SC` / `TC` / `JP` / `KR`, `Noto Serif CJK SC` / `TC` / `JP` / `KR`
   Always pair Latin fonts with the matching CJK family (`"Inter", "Noto Sans CJK SC", sans-serif` or `"Vollkorn", "Noto Serif CJK SC", serif`) whenever CJK text appears.
3. **Real charting and icon libraries, never crude hand-rolled hacks.** Bundle offline `echarts.min.js` (with `{ renderer: "svg" }` so PDF text stays crisp and selectable) and `lucide.min.js` beside your HTML using `html_canvas_scaffold` (`vendor: ["echarts", "lucide"]`) or by copying from `/app/skills/html-canvas/assets/vendor/`. Never hand-draw illustrations or photos as SVG; use user assets, `image-generation`, or clean geometric diagrams.
4. **Aggressive restraint on copy and chrome.** Use the user's supplied text verbatim unless asked to edit. Cut decorative slogans, eyebrow-plus-pill clutter, status badges on every header/cell, and repetitive framing text. Put metadata and sources quietly where readers expect them.
5. **Intentional color, zero AI defaults.** Derive palettes from the subject and medium. Avoid automatic purple-blue gradients, cyan glows on dark navy, and generic cream-with-terracotta templates.

## Working with the user

- Inspect supplied files, screenshots, brand material, and existing artifacts first; match an existing visual vocabulary when extending it.
- Ask one short clarifying round only when visual direction is genuinely open and unspecified.
- For targeted follow-up edits, change only what was requested. For major restyles, copy the file first (`deck.html` → `deck-v2.html`).
- For side-by-side variations, place labeled options (`A`, `B`, `C`) in one artifact with deliberate structural differences.

## Runtime & paths

- Canvas pages run as static files in a sandboxed frame with no server side (`localStorage`, `sessionStorage`, and cookies persist per canvas).
- Always use relative paths (`./style.css`, `./echarts.min.js`, `./assets/photo.png`). Paths starting with `/` fail.
- Frameworks are fine when built statically with a relative base (`vite build --base ./`, then show `dist/index.html`). Do not run dev servers for the user.
- For `inline` visuals, adopt the host theme tokens with fallbacks: `var(--mb-bg)`, `--mb-surface`, `--mb-text`, `--mb-muted`, `--mb-border`, `--mb-accent`, `--mb-font`, and `html[data-meowbert-theme="dark"]`.
- `window.meowbert.run({ prompt, title })` lets an interactive canvas trigger a follow-up prompt.

## Tools

- `show_canvas`: display an HTML file, image, or Mermaid file (`inline` for content-sized widgets; `panel` for decks, sites, dashboards, and documents) and run a sandbox load check.
- `create_project_canvas`: create a persistent canvas in `canvases/<slug>/` only when the user wants something kept across tasks.
- `html_canvas_scaffold`: copy a starter (`slide-deck`, `document`, `report-pages`, `prototype`, `animation`) and optional offline `vendor` bundles (`["echarts", "lucide"]`) beside the HTML.
- `html_canvas_render`: render an HTML file or directory in Chromium into:
  - per-page PNG previews (`preview/page-XX.png`)
  - a full-deck **`contact-sheet.png`** (for multi-page work)
  - **`diagnostics.visual_audit`** (text collisions, clipped inner containers, small slide text, empty-box voids, nested cards, word density, and fallback fonts)
  - optional vector PDF (`create_pdf: true`)
  Defaults to canonical `1920×1080` for `layout="slides"`.
- `html_canvas_export_html`: inline local static CSS, classic scripts, images, and fonts into one portable HTML file.
- `scripts/html-canvas-cli.mjs`: shell CLI equivalent for `scaffold`, `render`, `check`, and `export-html`.

## Mandatory visual review loop

Never deliver a rendered deck or multi-page artifact without inspecting the pixels:

1. Render previews first (`create_pdf: false`) with `html_canvas_render`.
2. Read `diagnostics` and `diagnostics.visual_audit`. Treat `page_overflow_warnings`, `text_collisions`, `inner_overflows`, console/request errors, and fallback-font warnings as defects to fix. Treat `empty_box_voids`, `small_text_warnings`, `nested_cards`, and `density_warning` flags as concrete layout issues to resolve unless the user explicitly requested dense packing.
3. For decks and multi-page documents, inspect `contact_sheet_path` (`contact-sheet.png`) with `view_image` first to evaluate full-set pacing, layout variety, surface polarity rhythm, and whitespace balance at a glance.
4. Inspect individual page PNGs for the cover, every chart/data page, and every page flagged by `visual_audit` (or all pages on a new deck). For long decks, you may delegate per-page inspection to a subagent with the preview paths and visual criteria.
5. Fix all visual and structural problems in one coherent pass, re-render with `create_pdf: true`, and verify the final pages before delivery.

## PDF finishing & delivery

- Export Canvas PDFs directly with `html_canvas_render` (`create_pdf: true`) so text and SVG charts stay crisp and selectable. Use `pypdf` only for merging/reordering/metadata and `reportlab` only for small PDF-only overlays.
- Keep the editable HTML/CSS/JS and local assets beside the final output. State which file is the editable source and which files are the final deliverables.
