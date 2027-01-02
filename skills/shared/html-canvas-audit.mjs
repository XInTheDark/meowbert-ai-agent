// DOM and computed-style visual auditor run inside Playwright Chromium after page stabilization.
// Catches geometric defects (text collisions, clipped inner containers, dead card voids, tiny slide
// text, wall-of-text density, and fallback fonts) that outer page-overflow checks miss.

const LEGACY_FALLBACK_FONTS = [
  "wenquanyi",
  "wqy",
  "freesans",
  "freeserif",
  "dejavu",
  "unifont"
];

function createEmptyPageAudit(pageLabel, sourcePath) {
  return {
    page_label: pageLabel,
    source_path: sourcePath,
    metrics: {
      latin_words: 0,
      cjk_chars: 0,
      effective_words: 0,
      card_count: 0,
      min_font_px: null
    },
    text_collisions: [],
    inner_overflows: [],
    small_text_warnings: [],
    empty_box_voids: [],
    nested_cards: [],
    density_warning: null,
    card_clutter_warning: null,
    fallback_fonts: []
  };
}

// Executed inside the browser via page.evaluate; kept self-contained so Playwright can serialize it.
function runBrowserPageAudit({ selector, layout, legacyFonts }) {
  const isSlide = layout === "slides";
  const pageNodes = selector
    ? Array.from(document.querySelectorAll(selector))
    : [document.getElementById("__MEOWBERT_FIXED_PAGE_ROOT__") ?? document.body];

  function shortSelector(el) {
    if (!(el instanceof Element)) return "unknown";
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const cls = typeof el.className === "string"
      ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join("")
      : "";
    return `${tag}${id}${cls}`;
  }

  function snippet(text, max = 64) {
    const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
    return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
  }

  function isVisible(el, style) {
    if (!style || style.display === "none" || style.visibility === "hidden") return false;
    const opacity = Number.parseFloat(style.opacity ?? "1");
    if (!Number.isFinite(opacity) || opacity < 0.2) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0.5 && rect.height > 0.5;
  }

  function parseRgba(value) {
    const match = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i.exec(String(value ?? ""));
    if (!match) return null;
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] === undefined ? 1 : Number(match[4])
    };
  }

  function colorsDiffer(a, b) {
    if (!a || !b || a.a < 0.08) return false;
    return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) > 18;
  }

  function hasVisibleBorder(style) {
    const sides = ["Top", "Right", "Bottom", "Left"];
    let count = 0;
    for (const side of sides) {
      const width = Number.parseFloat(style[`border${side}Width`] ?? "0");
      const borderStyle = style[`border${side}Style`];
      const color = parseRgba(style[`border${side}Color`]);
      if (width >= 0.5 && borderStyle && borderStyle !== "none" && (!color || color.a >= 0.08)) {
        count += 1;
      }
    }
    return count >= 2;
  }

  function nearestBlockOwner(node, root) {
    let cur = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    while (cur && cur !== root) {
      const tag = cur.tagName.toLowerCase();
      if (tag === "text" || tag === "tspan") {
        return cur.closest("text") ?? cur;
      }
      const display = getComputedStyle(cur).display;
      if (display !== "inline" && display !== "contents") {
        return cur;
      }
      cur = cur.parentElement;
    }
    return root;
  }

  function collectTextBoxes(root) {
    const boxesByOwner = new Map();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue ?? "";
      if (!raw.trim()) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const tag = parent.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "noscript") continue;
      const style = getComputedStyle(parent);
      if (!isVisible(parent, style)) continue;

      const owner = nearestBlockOwner(parent, root);
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width >= 2 && r.height >= 2);
      if (rects.length === 0) continue;

      let entry = boxesByOwner.get(owner);
      if (!entry) {
        entry = { owner, rects: [], text: "" };
        boxesByOwner.set(owner, entry);
      }
      entry.rects.push(...rects);
      entry.text = `${entry.text} ${raw}`.trim();
    }

    const svgTexts = root.querySelectorAll("svg text");
    for (const el of svgTexts) {
      const style = getComputedStyle(el);
      if (!isVisible(el, style)) continue;
      const text = (el.textContent ?? "").trim();
      if (!text) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      boxesByOwner.set(el, { owner: el, rects: [rect], text });
    }

    return Array.from(boxesByOwner.values());
  }

  function detectTextCollisions(root) {
    const items = collectTextBoxes(root);
    const collisions = [];
    const seen = new Set();

    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;

        let worstOverlap = null;
        for (const ra of a.rects) {
          for (const rb of b.rects) {
            const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
            const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            if (ox < 4 || oy < 4) continue;
            const area = ox * oy;
            const minArea = Math.min(ra.width * ra.height, rb.width * rb.height);
            if (minArea <= 0 || area / minArea < 0.15) continue;
            if (!worstOverlap || area > worstOverlap.area) {
              worstOverlap = { ox: Math.round(ox), oy: Math.round(oy), area };
            }
          }
        }

        if (worstOverlap) {
          const key = `${shortSelector(a.owner)}|${shortSelector(b.owner)}|${snippet(a.text, 24)}|${snippet(b.text, 24)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          collisions.push({
            first_selector: shortSelector(a.owner),
            first_text: snippet(a.text, 48),
            second_selector: shortSelector(b.owner),
            second_text: snippet(b.text, 48),
            overlap_x_px: worstOverlap.ox,
            overlap_y_px: worstOverlap.oy
          });
          if (collisions.length >= 12) return collisions;
        }
      }
    }
    return collisions;
  }

  function detectInnerOverflows(root) {
    const overflows = [];
    const descendants = root.querySelectorAll("*");
    for (const el of descendants) {
      if (!(el instanceof HTMLElement)) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "svg") continue;
      const style = getComputedStyle(el);
      if (!isVisible(el, style)) continue;
      const clipsX = ["hidden", "clip", "scroll", "auto"].includes(style.overflowX);
      const clipsY = ["hidden", "clip", "scroll", "auto"].includes(style.overflowY);
      if (!clipsX && !clipsY) continue;
      const ox = clipsX ? Math.max(0, Math.ceil(el.scrollWidth - el.clientWidth)) : 0;
      const oy = clipsY ? Math.max(0, Math.ceil(el.scrollHeight - el.clientHeight)) : 0;
      if (ox <= 2 && oy <= 2) continue;
      const text = snippet(el.innerText, 56);
      if (!text && !el.querySelector("svg, img, canvas")) continue;
      overflows.push({
        selector: shortSelector(el),
        text_snippet: text,
        overflow_x_px: ox,
        overflow_y_px: oy
      });
      if (overflows.length >= 10) break;
    }
    return overflows;
  }

  function detectSmallTextAndDensity(root, pageRect) {
    const scaleTo1920 = pageRect.width > 0 ? 1920 / pageRect.width : 1;
    const rawText = (root.innerText ?? "").replace(/\s+/g, " ").trim();
    const cjkMatches = rawText.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g) ?? [];
    const nonCjk = rawText.replace(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g, " ").trim();
    const latinWords = nonCjk ? nonCjk.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length : 0;
    const cjkChars = cjkMatches.length;
    const effectiveWords = latinWords + Math.round(cjkChars / 2);

    const smallWarnings = [];
    let minFontPx = null;

    if (isSlide) {
      const textBlocks = collectTextBoxes(root);
      for (const item of textBlocks) {
        const el = item.owner;
        if (!(el instanceof Element)) continue;
        const style = getComputedStyle(el);
        const computedPx = Number.parseFloat(style.fontSize ?? "0");
        if (!Number.isFinite(computedPx) || computedPx <= 0) continue;
        const normalizedPx = Number((computedPx * scaleTo1920).toFixed(1));
        if (minFontPx === null || normalizedPx < minFontPx) minFontPx = normalizedPx;

        const tagName = el.tagName.toLowerCase();
        const inFooterOrHeader = Boolean(el.closest("footer, header, figcaption, caption"));
        const isBodyProse = !inFooterOrHeader && (
          (["p", "li", "dd"].includes(tagName) && item.text.length >= 24)
          || (["div", "td"].includes(tagName) && item.text.length >= 56)
        );
        const isTooSmall = normalizedPx < 15.5 || (isBodyProse && normalizedPx < 21.5);
        if (isTooSmall) {
          smallWarnings.push({
            selector: shortSelector(el),
            text_snippet: snippet(item.text, 48),
            computed_px: Number(computedPx.toFixed(1)),
            normalized_1920_px: normalizedPx,
            threshold_px: isBodyProse ? 22 : 16
          });
        }
      }
      smallWarnings.sort((a, b) => a.normalized_1920_px - b.normalized_1920_px);
    }

    return {
      latin_words: latinWords,
      cjk_chars: cjkChars,
      effective_words: effectiveWords,
      min_font_px: minFontPx,
      small_text_warnings: smallWarnings.slice(0, 8),
      density_warning: isSlide && effectiveWords > 120
        ? {
            effective_words: effectiveWords,
            latin_words: latinWords,
            cjk_chars: cjkChars,
            message: `Slide contains ~${effectiveWords} effective words (${latinWords} Latin words, ${cjkChars} CJK chars), exceeding the 120-word read-ahead ceiling. Move detail to speaker notes or split the slide.`
          }
        : null
    };
  }

  function detectCardVoidsAndClutter(root, pageRect) {
    if (!isSlide) {
      return { card_count: 0, empty_box_voids: [], nested_cards: [], card_clutter_warning: null };
    }
    const pageArea = Math.max(1, pageRect.width * pageRect.height);
    const scaleYTo1080 = pageRect.height > 0 ? 1080 / pageRect.height : 1;
    const pageBg = parseRgba(getComputedStyle(root).backgroundColor);
    const cardEls = [];

    for (const el of root.querySelectorAll("div, section, article, aside, figure")) {
      if (!(el instanceof HTMLElement) || el === root) continue;
      if (el.querySelector("canvas")) continue;
      const style = getComputedStyle(el);
      if (!isVisible(el, style)) continue;
      const rect = el.getBoundingClientRect();
      const areaRatio = (rect.width * rect.height) / pageArea;
      if (areaRatio < 0.03 || areaRatio > 0.85) continue;

      const bg = parseRgba(style.backgroundColor);
      const isCardSurface = hasVisibleBorder(style) || colorsDiffer(bg, pageBg);
      if (!isCardSurface) continue;
      cardEls.push({ el, rect, style, areaRatio });
    }

    const nestedCards = [];
    const topLevelCards = [];
    for (const candidate of cardEls) {
      const parentCard = cardEls.find((other) => other !== candidate && other.el.contains(candidate.el));
      if (parentCard) {
        nestedCards.push({
          outer_selector: shortSelector(parentCard.el),
          inner_selector: shortSelector(candidate.el)
        });
      } else if (candidate.areaRatio >= 0.06) {
        topLevelCards.push(candidate);
      }
    }

    const emptyBoxVoids = [];
    for (const card of cardEls) {
      if (card.areaRatio < 0.12) continue;
      if (card.el.querySelector("svg")) {
        const svgRect = card.el.querySelector("svg").getBoundingClientRect();
        if (svgRect.height > card.rect.height * 0.55) continue;
      }
      const padBottom = Number.parseFloat(card.style.paddingBottom ?? "0") || 0;
      const padTop = Number.parseFloat(card.style.paddingTop ?? "0") || 0;
      const innerHeight = card.rect.height - padTop - padBottom;
      if (innerHeight < 140) continue;

      let maxContentBottom = card.rect.top + padTop;
      const contentNodes = card.el.querySelectorAll("*");
      for (const child of contentNodes) {
        if (!(child instanceof Element)) continue;
        const cStyle = getComputedStyle(child);
        if (!isVisible(child, cStyle)) continue;
        const hasOwnContent = Array.from(child.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.nodeValue ?? "").trim().length > 0
        ) || ["svg", "img", "canvas", "table", "hr"].includes(child.tagName.toLowerCase());
        if (!hasOwnContent) continue;
        const cRect = child.getBoundingClientRect();
        if (cRect.bottom <= card.rect.bottom + 4) {
          maxContentBottom = Math.max(maxContentBottom, cRect.bottom);
        }
      }

      const trailingVoidPx = Math.max(0, (card.rect.bottom - padBottom) - maxContentBottom);
      const voidRatio = trailingVoidPx / innerHeight;
      const normalizedVoidPx = Math.round(trailingVoidPx * scaleYTo1080);
      if (voidRatio > 0.30 && normalizedVoidPx > 120) {
        emptyBoxVoids.push({
          selector: shortSelector(card.el),
          void_percent: Math.round(voidRatio * 100),
          void_px_1080p: normalizedVoidPx,
          message: `Box "${shortSelector(card.el)}" leaves ${Math.round(voidRatio * 100)}% (${normalizedVoidPx}px) empty void at the bottom. Remove the enclosing box or avoid stretching it to fill height.`
        });
      }
    }

    return {
      card_count: topLevelCards.length,
      empty_box_voids: emptyBoxVoids.slice(0, 6),
      nested_cards: nestedCards.slice(0, 6),
      card_clutter_warning: topLevelCards.length > 4
        ? {
            card_count: topLevelCards.length,
            message: `Slide has ${topLevelCards.length} boxed card surfaces. Replace card grids with open typography, hairlines, or whitespace.`
          }
        : null
    };
  }

  function detectFallbackFonts(root, cjkChars) {
    const issues = [];
    const seen = new Set();

    if ("fonts" in document) {
      for (const face of document.fonts) {
        if (face.status === "error") {
          const key = `failed:${face.family}`;
          if (!seen.has(key)) {
            seen.add(key);
            issues.push({ kind: "font_load_failed", family: face.family });
          }
        }
      }
    }

    const sampleEls = [root, ...Array.from(root.querySelectorAll("h1, h2, h3, p, li, td")).slice(0, 20)];
    for (const el of sampleEls) {
      const family = (getComputedStyle(el).fontFamily ?? "").trim();
      const lower = family.toLowerCase();
      for (const legacy of legacyFonts) {
        if (lower.includes(legacy)) {
          const key = `legacy:${legacy}`;
          if (!seen.has(key)) {
            seen.add(key);
            issues.push({
              kind: "legacy_font_declared",
              family,
              matched: legacy
            });
          }
        }
      }
      if (cjkChars > 10 && !/(noto\s+(sans|serif)\s+cjk|source\s+han|pingfang|hiragino|microsoft\s+yahei|noto\s+sans\s+sc|noto\s+serif\s+sc)/i.test(family)) {
        const key = "cjk_font_missing_in_stack";
        if (!seen.has(key)) {
          seen.add(key);
          issues.push({
            kind: "cjk_font_missing_in_stack",
            family,
            message: "CJK text detected without a Noto Sans/Serif CJK family in font-family."
          });
        }
      }
    }

    return issues;
  }

  return pageNodes.map((node, index) => {
    const rect = node.getBoundingClientRect();
    const density = detectSmallTextAndDensity(node, rect);
    const cards = detectCardVoidsAndClutter(node, rect);
    return {
      page_index: index,
      page_label: node.getAttribute?.("data-label") || `page-${String(index + 1).padStart(2, "0")}`,
      metrics: {
        latin_words: density.latin_words,
        cjk_chars: density.cjk_chars,
        effective_words: density.effective_words,
        card_count: cards.card_count,
        min_font_px: density.min_font_px
      },
      text_collisions: detectTextCollisions(node),
      inner_overflows: detectInnerOverflows(node),
      small_text_warnings: density.small_text_warnings,
      empty_box_voids: cards.empty_box_voids,
      nested_cards: cards.nested_cards,
      density_warning: density.density_warning,
      card_clutter_warning: cards.card_clutter_warning,
      fallback_fonts: detectFallbackFonts(node, density.cjk_chars)
    };
  });
}

export async function auditHtmlCanvasPage(page, { selector = null, layout = "slides", sourcePath, pageLabel = null }) {
  const raw = await page.evaluate(runBrowserPageAudit, {
    selector,
    layout,
    legacyFonts: LEGACY_FALLBACK_FONTS
  });

  if (!Array.isArray(raw)) {
    return [createEmptyPageAudit(pageLabel ?? "page-01", sourcePath)];
  }

  return raw.map((entry, index) => ({
    page_label: pageLabel ?? `page-${String(index + 1).padStart(2, "0")}${entry.page_label && !entry.page_label.startsWith("page-") ? ` (${entry.page_label})` : ""}`,
    source_path: sourcePath,
    metrics: entry.metrics,
    text_collisions: entry.text_collisions ?? [],
    inner_overflows: entry.inner_overflows ?? [],
    small_text_warnings: entry.small_text_warnings ?? [],
    empty_box_voids: entry.empty_box_voids ?? [],
    nested_cards: entry.nested_cards ?? [],
    density_warning: entry.density_warning ?? null,
    card_clutter_warning: entry.card_clutter_warning ?? null,
    fallback_fonts: entry.fallback_fonts ?? []
  }));
}

export function summarizeVisualAudit(pageReports) {
  const reports = Array.isArray(pageReports) ? pageReports : [];
  const counts = {
    text_collisions: 0,
    inner_overflows: 0,
    small_text_pages: 0,
    empty_box_void_pages: 0,
    nested_card_pages: 0,
    dense_pages: 0,
    card_clutter_pages: 0,
    fallback_font_pages: 0
  };

  const flaggedPages = [];
  for (const report of reports) {
    const reasons = [];
    if (report.text_collisions.length > 0) {
      counts.text_collisions += report.text_collisions.length;
      reasons.push(`${report.text_collisions.length} text collision(s)`);
    }
    if (report.inner_overflows.length > 0) {
      counts.inner_overflows += report.inner_overflows.length;
      reasons.push(`${report.inner_overflows.length} clipped inner container(s)`);
    }
    if (report.small_text_warnings.length > 0) {
      counts.small_text_pages += 1;
      reasons.push(`small text (min ${report.metrics.min_font_px}px)`);
    }
    if (report.empty_box_voids.length > 0) {
      counts.empty_box_void_pages += 1;
      reasons.push(`${report.empty_box_voids.length} empty-box void(s)`);
    }
    if (report.nested_cards.length > 0) {
      counts.nested_card_pages += 1;
      reasons.push("nested cards");
    }
    if (report.density_warning) {
      counts.dense_pages += 1;
      reasons.push(`high density (~${report.metrics.effective_words} words)`);
    }
    if (report.card_clutter_warning) {
      counts.card_clutter_pages += 1;
      reasons.push(`${report.metrics.card_count} boxed cards`);
    }
    if (report.fallback_fonts.length > 0) {
      counts.fallback_font_pages += 1;
      reasons.push("fallback font");
    }
    if (reasons.length > 0) {
      flaggedPages.push({ page_label: report.page_label, reasons });
    }
  }

  const needsVisualRevision = flaggedPages.length > 0;
  return {
    counts,
    needs_visual_revision: needsVisualRevision,
    flagged_pages: flaggedPages,
    pages: reports
  };
}
