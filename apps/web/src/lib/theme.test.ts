import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isThemeDark, isThemeMode, resolveTheme, THEME_FAMILIES, THEME_GROUPS, themeLabel } from "./theme";
import { THEME_MODE_VALUES } from "./types";

const themesCss = readFileSync(new URL("../styles/themes.css", import.meta.url), "utf8");
/** Every declaration that applies to a theme, including blocks it shares with its family. */
function declarationsFor(theme: string): string {
  return [...themesCss.matchAll(/([^{}]*)\{([^}]*)\}/g)]
    .filter((rule) => rule[1].includes(`[data-theme="${theme}"]`))
    .map((rule) => rule[2])
    .join("\n");
}

const familyThemes = THEME_FAMILIES.flatMap((family) => [family.light, family.dark].filter(Boolean) as string[]);

describe("theme lineup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("offers every supported theme in exactly one picker family", () => {
    expect([...familyThemes, "system"].sort()).toEqual([...THEME_MODE_VALUES].sort());
    expect(new Set(familyThemes).size).toBe(familyThemes.length);
  });

  it("puts every family in a picker group", () => {
    for (const family of THEME_FAMILIES) expect(THEME_GROUPS).toContain(family.group);
  });

  it("ships a palette with the full color contract for every theme", () => {
    const contract = ["--bg", "--bg-soft", "--surface", "--surface-soft", "--surface-muted", "--border", "--text",
      "--text-muted", "--brand", "--brand-strong", "--danger", "--warning", "--success", "--button-text"];
    for (const theme of familyThemes) {
      const block = declarationsFor(theme);
      for (const token of contract) expect(block, `${theme} ${token}`).toContain(`${token}:`);
      expect(block, `${theme} color-scheme`).toMatch(isThemeDark(theme) ? /color-scheme: dark/ : /color-scheme: light/);
    }
  });

  it("no longer accepts retired themes", () => {
    for (const retired of ["usa", "openai-pride", "index-light", "tide-dark", "signal-light", "contrast-light", "contrast-dark"]) {
      expect(isThemeMode(retired)).toBe(false);
      expect(themesCss).not.toContain(`"${retired}"`);
    }
  });

  it("names saved choices the way the picker shows them", () => {
    expect(themeLabel("google-dark")).toBe("Google Dark");
    expect(themeLabel("light")).toBe("Meowbert Light");
    expect(themeLabel("viber")).toBe("Viber");
    expect(themeLabel("system")).toBe("System");
  });

  it("resolves the system theme from the device preference and falls back to dark", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("dark") }));
    expect(resolveTheme("system")).toBe("dark");
    expect(resolveTheme("reader-light")).toBe("reader-light");

    vi.stubGlobal("window", undefined);
    vi.stubGlobal("matchMedia", undefined);
    expect(resolveTheme("system")).toBe("dark");
  });
});
