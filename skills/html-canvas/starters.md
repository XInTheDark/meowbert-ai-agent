# Canvas starters

Use a starter when it saves setup time. Replace sample content and adapt typography and palette to fit the subject; the starter provides structural mechanics, not a fixed look.

- `slide-deck`: canonical `1920×1080` single-file deck on `<meowbert-deck>` with companion `meowbert-deck.js` (keyboard navigation, overview grid `G`, speaker notes `N`, URL slide hash, exact one-slide-per-page PDF printing).
- `document`: flowing document on `<meowbert-document mode="flow" paper="a4">` with companion `meowbert-document.js` (`a4`, `letter`, `legal`). Use `mode="pages"` with `<section data-meowbert-page>` children for explicit composed pages.
- `report-pages`: explicit fixed A4 editorial page wrappers.
- `prototype`: browser/device frame helpers (`meowbert-starters.css`) with `.browser-frame`, `.device-frame`, and `.image-placeholder`.
- `animation`: CSS animation shell with Replay and reduced-motion support. Static captures freeze finite animations near their final frame; for JS timelines, set `window.__MEOWBERT_READY__ = true` once the intended static frame is rendered.

## Offline vendor libraries

Pass `vendor: ["echarts", "lucide"]` to `html_canvas_scaffold` (or `--vendor echarts,lucide` to `scripts/html-canvas-cli.mjs scaffold`) to copy bundled offline browser builds beside your HTML:

- `echarts.min.js`: vector SVG charting (`echarts.init(el, null, { renderer: "svg" })`)
- `lucide.min.js`: crisp geometric SVG icons

## Export & rendering

Set `data-meowbert-kind="slides"`, `"document"`, or `"web"` on `<html>`. Keep stable `data-meowbert-id` attributes across revisions so selections stay easy to locate.

Use `html_canvas_render` with `layout="slides"` for decks (defaults to `1920×1080`), `layout="pages"` for explicit multi-page documents, and `layout="single"` for continuous web/flowing captures. Multi-page renders automatically generate `contact-sheet.png` and `diagnostics.visual_audit`.

`html_canvas_export_html` (or CLI `export-html`) inlines local CSS, classic scripts, images, and fonts into one portable standalone HTML file. Bundle module scripts and copy external assets into the document folder first.
