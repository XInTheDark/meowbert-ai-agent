# Slide Deck Design Guide

A slide deck is a visual argument read at a glance, not a printed report sliced into 16:9 rectangles. Every slide should have one clear takeaway, a deliberate focal point, and enough breathing room that its structure is legible in three seconds.

## 1. Choose the density mode first

Match density to how the deck will be used:

- **Presentation mode (default):** Built to be presented or scanned rapidly. Target **35–60 words** (or **80–120 CJK characters**) per slide. One core claim, one visual or structured comparison, short scannable phrases. Move supporting detail, citations, and nuance into `data-notes` speaker notes or a companion report.
- **Read-ahead / decision-brief mode:** Used when the user explicitly asks for a standalone, self-contained executive or research deck. Ceiling is **~100–120 effective words** per slide—still organized into crisp visual blocks, charts, or clean hairline tables, **never** walls of multi-sentence bullet paragraphs. If a slide exceeds 120 words, split the argument across two slides.

Never open bullets with a bold label and a colon (`**Topic:** long paragraph...`). If items need labels, use a two-column key/value grid, a clean hairline table, or short parallel subheads without bullet markers.

## 2. Storyboard before writing HTML

Before writing CSS or markup, draft a compact slide-by-slide storyboard in your thinking or scratch notes:

```text
01 | Cover: Title + context | Cover (asymmetric) | Dark anchor
02 | Overall verdict & score | Big-stat hero + diverging chart | Light
03 | Funding divide overview | Open 3-column comparison (no cards) | Light
04 | Key schemes & rules | Editorial hairline table | Light
05 | Cost & penalty math | Full-bleed horizontal chart + 2 callouts | Light
06 | Beat shift: Admissions | Section divider | Dark anchor
...
```

Lock down three things in the storyboard:
- **No two consecutive slides use the same layout archetype.**
- **Every 10–12 slide deck has 2–3 visual rhythm shifts:** e.g., an inverted-polarity cover/verdict/divider slide, a full-bleed data chart slide, and at least one spacious single-statement slide.
- **Visual elements carry the argument:** At least half of the content slides should lead with a chart, table, big metric, or structured diagram rather than pure text.

## 3. Open-canvas composition (anti-carditis)

Most bad generated decks fail for one reason: **wrapping every group of text inside rounded bordered cards stretched to fill the slide height.**

- **Default to open canvas, not cards.** Put typography, tables, and charts directly on the slide background. Separate zones with generous whitespace (`48–72px` gutters), alignment to a 12-column grid, or a single `1px` hairline rule.
- **Never stretch a bordered or tinted box to fill unused height.** If you use a subtle surface panel to isolate a single takeaway or metric strip, size it to its content (`align-self: start; height: auto`), never `flex: 1` or `height: 100%` leaving 30–40% empty void at the bottom.
- **No nested cards.** Never place a shaded box inside a bordered card.
- **No decorative accent stripes.** Skip `border-left: 4px solid` and `border-top: 3px solid` stripes on every block.
- **No pill-badge spam.** Do not stick pastel rounded pills onto every card header, table cell, or cover footer. Use plain typographic weight, subtle color text, or a single indicator dot only where categorical scanning genuinely requires it.
- **Keep slide chrome minimal.** Avoid repeating a four-layer boilerplate header/footer (eyebrow + divider + H1 + subtitle + bottom divider + multi-line sources + confidence badge) on every slide. Keep the running header to a quiet section label and slide number (or omit it on covers, section breaks, and full-bleed heroes). Put source lines in one quiet, concise footer line (`≥ 16px`), only on data slides.

## 4. Nine composable slide archetypes

Mix and match these archetypes so each slide's geometry fits its content:

1. **Cover:** Bold typographic hierarchy with generous negative space (asymmetric left-aligned title with a clean geometric accent or full-bleed image/dark panel). Never cram a 4-card table of contents or status pills onto the cover.
2. **Verdict / Hero Stat:** One dominant number or short thesis statement (`80–140px`) paired with 2–3 crisp supporting facts. Ideal on an inverted (dark or deep-accent) surface to anchor the start or climax of a section.
3. **Section Beat:** Minimal chapter break signaling a shift in topic—large section numeral or title, one short framing line, wide open negative space.
4. **Asymmetric Split (40/60 or 60/40):** Primary visual, chart, or diagram in the wider column; concise synthesis (headline + 2–3 short points) in the narrower column. No outer border boxes around either column.
5. **Full-Bleed Data / Chart:** Action-oriented takeaway headline at the top, then a large vector ECharts figure occupying 65–75% of the slide with direct annotations and minimal chart furniture.
6. **Editorial Hairline Table:** Clean full-width or two-thirds-width table using only horizontal hairlines (strong top rule, thin row dividers, no vertical grid lines, no outer box). Right-align tabular numbers (`font-variant-numeric: tabular-nums`), highlight at most one decisive column or row with subtle ink weight or tint.
7. **Open Comparison (2 or 3 columns):** Parallel columns directly on the canvas separated by `48–64px` whitespace or thin vertical rules, sharing exact top baselines and typographic hierarchy.
8. **Mechanism / Flow Diagram:** Clean structured SVG flow, matrix, or timeline with crisp arrows, generous padding around labels, and short annotations—no text boxes overflowing with sentences.
9. **Decisive Close:** Clear 2-branch decision split or final takeaway matching the deck's visual language (do not suddenly switch to an unrelated theme on the final slide).

## 5. Canonical 1920×1080 canvas & typography

Always author `<meowbert-deck width="1920" height="1080">` with outer safe margins of `80–96px` (`--margin-x: 96px; --margin-y: 72px`).

| Role | Size at 1920×1080 | Line Height | Weight / Treatment |
| --- | --- | --- | --- |
| Cover title / Hero stat | `72–128px` | `0.98–1.08` | Bold or light display, tight tracking (`-0.02em` Latin) |
| Slide title (claim) | `44–56px` | `1.10–1.18` | Semibold/Bold; max 2 lines, ideally 1 |
| Lead / Subtitle (optional) | `24–28px` | `1.35–1.45` | Regular, muted ink; omit if title already says it |
| Section subhead / Table header | `24–28px` | `1.25` | Semibold |
| Body text & list items | `22–26px` | `1.45–1.55` | Regular; never below `22px` for prose |
| Chart labels & table cells | `18–22px` | `1.30` | Regular/Medium, `tabular-nums` |
| Quiet metadata / source line | `16–18px` | `1.35` | Muted ink; never below `16px` |

### CJK typography rules

When authoring Chinese, Japanese, or Korean slides:
- Always pair the Latin face with the matching bundled CJK face:
  - Sans decks: `font-family: "Inter", "Noto Sans CJK SC", "Noto Sans CJK TC", sans-serif;`
  - Serif/editorial headings: `font-family: "Vollkorn", "Noto Serif CJK SC", "Noto Serif CJK TC", serif;`
  - Mono data/numbers: `font-family: "JetBrains Mono", "Noto Sans CJK SC", monospace;`
- Never let Chromium fall back to `WenQuanYi`, `FreeSans`, or `Liberation`.
- Use slightly looser line height for CJK prose (`1.55–1.65`) and modest letter spacing (`0` to `0.01em`; avoid negative letter-spacing on CJK headings).
- Use full-width CJK punctuation consistently (`，`, `。`, `：`, `（`, `）`) and clean spacing between CJK text and Latin acronyms/numbers.

## 6. Curated art directions

When no brand system is provided, choose the direction that best matches the subject—or roll between 3 fitting candidates (`printf '%s\n' A B C | shuf -n1`). Keep one coherent system across the whole deck, using the system's own inverted surface for covers and section beats:

1. **Swiss Editorial** *(strategy, policy, executive briefs)*
   - Light canvas `#ffffff`, subtle surface `#f4f5f6`, primary ink `#111214`, muted `#525760`, hairline `#dcdfe4`, accent `#c9331b` (signal vermilion).
   - Inverted beat surface: `#111214` with `#f7f8fa` ink and `#ef5338` accent.
   - Type: `Inter` + `Noto Sans CJK SC`, `JetBrains Mono` for data indices.
2. **Broadsheet Research** *(empirical analysis, finance, macro, legal)*
   - Light canvas `#fafaf8`, subtle surface `#f0f0ec`, primary ink `#14191f`, muted `#4e5865`, hairline `#d8dce0`, accent `#184e77` (deep ink blue), secondary semantic `#b33a2b` (muted crimson for negatives only).
   - Inverted beat surface: `#132232` with `#f5f7f9` ink.
   - Type: `Vollkorn` + `Noto Serif CJK SC` headings; `Source Sans 3` + `Noto Sans CJK SC` body.
3. **Dark Studio Signal** *(AI, engineering, developer tools, product launches)*
   - Primary dark canvas `#0d1014`, elevated surface `#161b22`, primary ink `#f0f3f7`, muted `#9aa4b2`, hairline `#262e3a`, accent `#2dd4bf` (clean teal) or `#f59e0b` (amber).
   - Contrast light beat surface: `#f4f6f8` with `#0d1014` ink.
   - Type: `Inter` + `Noto Sans CJK SC`, `JetBrains Mono` for metrics/code.
4. **Architectural Monograph** *(design, culture, humanities, leadership)*
   - Light canvas `#fcfcfb`, subtle surface `#f3f1ed`, primary ink `#1a1a18`, muted `#5e5d59`, hairline `#dfddd7`, accent `#8c3f23` (burnt sienna).
   - Inverted beat surface: `#1c1b19` with `#f7f5f0` ink.
   - Type: `EB Garamond` + `Noto Serif CJK SC` display; `Inter` + `Noto Sans CJK SC` body.
5. **Technical Blueprint** *(systems, architecture, scientific, quantitative)*
   - Light canvas `#f6f8fb`, subtle surface `#eaeff6`, primary ink `#0f172a`, muted `#475569`, hairline `#cbd5e1`, accent `#1d4ed8` (cobalt).
   - Inverted beat surface: `#0f172a` with `#f8fafc` ink.
   - Type: `Source Sans 3` + `Noto Sans CJK SC`, `JetBrains Mono` for figures and tables.
6. **Modern Slab Report** *(operations, product reviews, education)*
   - Light canvas `#ffffff`, subtle surface `#f3f6f6`, primary ink `#182022`, muted `#4f5d60`, hairline `#d5dede`, accent `#0f6666` (deep spruce).
   - Inverted beat surface: `#0f292a` with `#f2f7f7` ink.
   - Type: `Roboto Slab` + `Noto Serif CJK SC` headings; `Lato` + `Noto Sans CJK SC` body.

## 7. Build & review workflow

1. Scaffold with `html_canvas_scaffold` (`template: "slide-deck"`, `vendor: ["echarts"]` if using charts, plus `"lucide"` if using icons).
2. Write the full deck in one HTML file inside `<meowbert-deck width="1920" height="1080">`, putting extra detail in each slide's `data-notes` attribute.
3. Render previews with `html_canvas_render` (`layout: "slides"`, `create_pdf: false`).
4. Check `diagnostics.visual_audit`:
   - Zero `page_overflow_warnings`, zero `text_collisions`, zero `inner_overflows`, zero `fallback_fonts`.
   - Resolve any `empty_box_voids`, `nested_cards`, `small_text_warnings`, or `density_warning`.
5. Call `view_image` on `contact_sheet_path` (`contact-sheet.png`) and judge the deck as a whole:
   - Do consecutive slides look visually distinct?
   - Does the eye immediately know where to look on every slide?
   - Are there awkward empty voids, wall-of-text slides, or cramped charts?
6. Open individual PNGs for the cover, every chart slide, and any slide that looked off on the contact sheet.
7. Revise in one coherent pass, re-render with `create_pdf: true`, and verify the updated slides and PDF.
