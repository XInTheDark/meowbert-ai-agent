# Web Pages, Dashboards & Interactive Artifacts Guide

Use this guide when building web pages, dashboards, interactive explainers, calculators, or UI prototypes in Canvas.

## 1. Put the working surface first

- **Interactive tools & dashboards:** Open directly on the live control surface, data view, or interactive canvas. Do not wrap an operational dashboard or calculator inside a decorative marketing hero, slogan stack, or feature-card grid.
- **Landing pages & sites:** Establish one clear visual thesis, strong typographic hierarchy, and intentional vertical rhythm instead of uniform rows of three identical icon-title-paragraph cards.
- **Inline widgets (`display: "inline"`):** Size naturally to content without fixed `100vh` heights, and respect Meowbert's light/dark theme variables (`--mb-bg`, `--mb-surface`, `--mb-text`, `--mb-muted`, `--mb-border`, `--mb-accent`, `--mb-font`) with crisp fallbacks.

## 2. Layout, hierarchy, and restraint

- Use CSS Grid and Flexbox with consistent spacing tokens (`4 / 8 / 12 / 16 / 24 / 32 / 48px`). Elements that align visually must share exact edges and gutters.
- Use borders, shadows, and card containers only when they denote distinct interactive objects, panels, or elevation layers—not as default wrappers around every block of text.
- Maintain accessible contrast (`≥ 4.5:1` for body text, `≥ 3:1` for large text and UI controls) in both light and dark themes.
- Ensure touch and click targets are comfortable (`≥ 36px` desktop, `≥ 44px` mobile) with clear hover, focus-visible, active, disabled, loading, and empty states.

## 3. Interaction and motion

- Use one or two purposeful transitions to clarify state changes, filtering, or spatial movement; respect `prefers-reduced-motion`.
- Keep controls self-explanatory: label what each button or toggle does rather than narrating the UI with explanatory paragraphs.
- Populate prototypes and dashboards with realistic, internally consistent data—never generic placeholder Latin or fake vanity metrics.
- Use bundled `echarts.min.js` for live charts and `lucide.min.js` for crisp vector icons so interactive artifacts work fully offline inside the sandboxed frame.

## 4. Verification

Call `show_canvas` to verify the live render inside the sandboxed frame, check console errors, failed requests, and blank renders, and open the returned screenshot with `view_image`. For multi-page sites or responsive layouts, render and inspect key views with `html_canvas_render`.
