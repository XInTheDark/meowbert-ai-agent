# PPTX aesthetic presets

Use `pptx-studio` when the user needs an editable PowerPoint (`.pptx`) deliverable or is filling/editing an existing `.pptx` template. For bespoke visual decks exported to PDF or viewed interactively, prefer `html-canvas`.

## Presets

- **modern-product:** High-contrast headings, clean neutral canvas, one strong accent color. Best for product reviews and operating updates.
- **investor-clean:** Restrained dark-navy accent, clean white surface, crisp typography for board decks and financial briefings.
- **academic-minimal:** Neutral serif typography with minimal chrome for research talks and technical methodology.

## Slide craft rules

- Keep one clear claim per slide; move supporting paragraphs into speaker notes rather than shrinking text or stuffing cards.
- Vary `layout` across consecutive slides (`balanced`, `visual-focus`, `metrics-grid`, `section-break`, `quote`) so the deck has visual rhythm.
- Keep bullets short (3–5 concise points, never multi-sentence paragraphs or `Bold label:` prefixes).
- Render to PDF with `pptx_render_pdf` and inspect every slide visually before delivery.
