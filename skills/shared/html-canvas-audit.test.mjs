import { describe, expect, it } from "vitest";
import { summarizeVisualAudit } from "./html-canvas-audit.mjs";

describe("summarizeVisualAudit", () => {
  it("reports clean pages as not needing visual revision", () => {
    const summary = summarizeVisualAudit([
      {
        page_label: "page-01 (Cover)",
        source_path: "/deck.html",
        metrics: { latin_words: 18, cjk_chars: 0, effective_words: 18, card_count: 0, min_font_px: 24 },
        text_collisions: [],
        inner_overflows: [],
        small_text_warnings: [],
        empty_box_voids: [],
        nested_cards: [],
        density_warning: null,
        card_clutter_warning: null,
        fallback_fonts: []
      }
    ]);

    expect(summary.needs_visual_revision).toBe(false);
    expect(summary.flagged_pages).toEqual([]);
    expect(summary.counts.text_collisions).toBe(0);
  });

  it("aggregates collisions, voids, small text, density, and fallback fonts", () => {
    const summary = summarizeVisualAudit([
      {
        page_label: "page-08 (Visas)",
        source_path: "/deck.html",
        metrics: { latin_words: 60, cjk_chars: 210, effective_words: 165, card_count: 5, min_font_px: 13.5 },
        text_collisions: [
          {
            first_selector: "text.bar-val",
            first_text: "86.0k",
            second_selector: "h3.chart-title",
            second_text: "F-1 Issuances",
            overlap_x_px: 28,
            overlap_y_px: 11
          }
        ],
        inner_overflows: [],
        small_text_warnings: [{ selector: "p.note", text_snippet: "Source...", computed_px: 13.5, normalized_1920_px: 13.5, threshold_px: 16 }],
        empty_box_voids: [{ selector: "div.card", void_percent: 42, void_px_1080p: 210, message: "void" }],
        nested_cards: [{ outer_selector: "div.outer", inner_selector: "div.inner" }],
        density_warning: { effective_words: 165, latin_words: 60, cjk_chars: 210, message: "dense" },
        card_clutter_warning: { card_count: 5, message: "too many cards" },
        fallback_fonts: [{ kind: "legacy_font_declared", family: "WenQuanYi Zen Hei", matched: "wenquanyi" }]
      }
    ]);

    expect(summary.needs_visual_revision).toBe(true);
    expect(summary.counts).toEqual({
      text_collisions: 1,
      inner_overflows: 0,
      small_text_pages: 1,
      empty_box_void_pages: 1,
      nested_card_pages: 1,
      dense_pages: 1,
      card_clutter_pages: 1,
      fallback_font_pages: 1
    });
    expect(summary.flagged_pages).toHaveLength(1);
    expect(summary.flagged_pages[0].reasons).toContain("1 text collision(s)");
    expect(summary.flagged_pages[0].reasons).toContain("1 empty-box void(s)");
  });
});
