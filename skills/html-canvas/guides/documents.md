# Designed Documents & Handouts Guide

Use this guide when authoring a report, brief, proposal, or handout in HTML Canvas (rather than Typst or Word). Documents are made for sustained reading, scanning, and reference—never borrow slide-deck card grids or web marketing heroes.

## 1. Choose flowing vs. composed pagination

- **Flowing documents (`<meowbert-document mode="flow" paper="a4">`)**: Default for narrative reports, briefs, memos, and guides. Text flows continuously on screen and Chromium paginates the PDF cleanly using CSS print rules (`break-after: avoid` on headings, `break-inside: avoid` on figures and table rows, `orphans: 3; widows: 3`).
- **Composed pages (`mode="pages"` or `report-pages`):** Use only when each page has a deliberate fixed magazine/editorial spread or one-pager composition. Wrap each page in `<section data-meowbert-page>`, keep every element comfortably inside the page box, and inspect every rendered page PNG plus `contact-sheet.png`.

## 2. Editorial grid, margins, and typography

- **Margins:** Generous page margins (`18–22mm` on A4 / `0.75–0.9in` on Letter). Never push text to the paper edge.
- **Measure:** Keep body prose between `60–75` characters per line (`32–42` CJK characters per line). On wide single-column pages, constrain prose width or use a clean 2-column editorial layout with a `8–10mm` gutter.
- **Type scale (print):**
  - Document title: `24–32pt`
  - Major section heading (`h2`): `15–18pt` with clear space above (`18–24pt`) and tighter space below (`6–8pt`)
  - Subheading (`h3`): `12–13pt` semibold
  - Body text: `10.5–11.5pt` with `1.5–1.6` line height (`1.6–1.7` for CJK)
  - Captions, table notes, running headers/footers: `8.5–9.5pt`
- **Bundled pairings:**
  - Editorial report: `Vollkorn` / `EB Garamond` + `Noto Serif CJK SC` headings with `Source Sans 3` + `Noto Sans CJK SC` body.
  - Modern technical/policy brief: `Inter` + `Noto Sans CJK SC` throughout, with `JetBrains Mono` for code, IDs, and tabular figures.

## 3. Restraint on boxes and callouts

- Put prose directly on crisp white or subtly tinted paper. Do not put every section inside a bordered card.
- Reserve a light tinted callout block (`padding: 12–16pt`, subtle background or thin top/left hairline) for genuinely distinct elements: an executive summary box, a caveat, or a key formula. At most one per page.
- Pair tables and ECharts SVG figures closely with the prose that interprets them; write figure captions that add context instead of repeating the heading.
- Repeat `<thead>` across page breaks automatically (`thead { display: table-header-group; }`).

## 4. Review before PDF delivery

Render with `html_canvas_render` (`layout: "pages"` for explicit pages, `layout: "single"` for flowing preview, then `create_pdf: true`), check `diagnostics.visual_audit` for clipped containers, fallback fonts, or text collisions, inspect `contact-sheet.png` for page rhythm and orphan headings, and verify the final PDF pages.
