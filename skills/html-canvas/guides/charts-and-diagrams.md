# Charts, Tables & Diagrams Guide

Data graphics exist to answer a specific visual question faster than prose. A sloppy or misleading chart is worse than no chart at all.

## 1. Use bundled ECharts (`renderer: "svg"`) for real charts

Do not build multi-series charts, bar charts with axes, or line charts out of ad hoc HTML `<div>` bars or hand-calculated SVG coordinates when ECharts handles scales, axes, grids, and labels cleanly.

Copy `echarts.min.js` beside your HTML via `html_canvas_scaffold` (`vendor: ["echarts"]`) or `cp /app/skills/html-canvas/assets/vendor/echarts.min.js ./`, load `<script src="./echarts.min.js"></script>`, and initialize every chart synchronously with the **SVG renderer** and **animations disabled** so screenshots and PDFs capture final vector graphics with selectable text:

```html
<div id="chart-scores" style="width: 100%; height: 520px;"></div>
<script>
  const chart = echarts.init(document.getElementById("chart-scores"), null, {
    renderer: "svg",
    width: 960,
    height: 520
  });
  chart.setOption({
    animation: false,
    textStyle: { fontFamily: '"Inter", "Noto Sans CJK SC", sans-serif', fontSize: 18 },
    grid: { left: 16, right: 80, top: 40, bottom: 32, containLabel: true },
    xAxis: { type: "value", min: -10, max: 10, splitLine: { lineStyle: { color: "#e5e7eb" } } },
    yAxis: { type: "category", data: ["Category A", "Category B"], axisLine: { show: false }, axisTick: { show: false } },
    series: [{ type: "bar", barWidth: 26, label: { show: true, position: "right" }, data: [8.5, -3.5] }]
  });
</script>
```

Set `window.__MEOWBERT_READY__ = true;` after all charts finish `setOption(...)`.

## 2. Visual honesty & scale discipline

- **Zero baseline for bar charts:** Bar length encodes magnitude, so bars must start at `0`.
- **Signed diverging data:** When a series contains both positive and negative values (e.g., `-10` to `+10`), plot them from a **shared vertical or horizontal zero axis** so negative values extend left/down and positive values extend right/up. Never draw a negative number as a bar extending in the positive direction.
- **Uniform axis ticks:** Use evenly spaced intervals (`-5, 0, +5, +10` or `0, 50k, 100k, 150k`). Never put irregular arbitrary tick values on a linear axis.
- **Do not mix incompatible units or qualitative items on one bar scale:** If one period changed regime (e.g., from a numeric rate to a non-numeric rule), annotate it separately or mark the break—never draw an arbitrary bar length for a non-numeric value.
- **Highlight the signal, mute the context:** Put the focal series in the accent color and supporting comparisons in neutral ink/muted tones. Avoid rainbow palettes.

## 3. Preventing label collisions & chart clutter

- **Always reserve explicit headroom:** Give column charts at least `top: 48` (more if value labels sit above the tallest bar) and horizontal bar charts `right: 96` (or `left`/`right` on diverging charts) so value labels never collide with chart titles or clip at the edge.
- **Keep chart titles outside the chart canvas:** Put the chart title and unit subtitle in normal HTML (`<h3>`, `<p>`) *above* the ECharts container with `margin-bottom: 16px` instead of inside ECharts' `title` option, so bar labels can never overlap the title.
- **Direct labels over legends:** When there are 1–3 series, label bars or lines directly and drop the legend box.
- **Strip unnecessary furniture:** Remove outer chart borders, dark grid boxes, redundant y-axes when every bar is directly labeled, and tick clutter. Keep faint horizontal or vertical gridlines (`1px`, low contrast) only where reading across values matters.
- **Readable chart typography:** On `1920×1080` slides, axis labels and data labels must be at least `18px`. On A4 documents, at least `9.5pt`.

## 4. Clean editorial tables

- Use real semantic `<table>`, `<thead>`, `<tbody>`, `<th>`, `<td>`.
- Prefer **horizontal hairlines only**: a darker `1.5–2px` rule under `<thead>`, subtle `1px` rules between rows, zero vertical cell borders, zero outer rounded card frame.
- Left-align text columns; right-align numeric columns with `font-variant-numeric: tabular-nums`.
- Do not wrap every status word in a pastel rounded pill. Use plain concise text, weight contrast, or a subtle semantic ink color (`#0f766e` / `#b42318`) with high contrast.
- Keep slide tables compact: at most 4–5 columns and 5–7 rows. Move full reference tables to a document.

## 5. Custom diagrams & icons

- Use inline SVG for conceptual diagrams (architectures, causal flows, timelines, 2×2 matrices) with an explicit `viewBox`, clean typography matching the document's font stack, consistent `1.5–2px` strokes, and generous padding (`≥ 14px`) inside every labeled node.
- For UI or conceptual icons, load bundled `lucide.min.js` (`vendor: ["lucide"]`) and call `lucide.createIcons()` rather than using emoji or hand-coded SVG blobs.
- Never hand-draw realistic illustrations, portraits, or scenes in SVG; use supplied assets or the `image-generation` skill.
