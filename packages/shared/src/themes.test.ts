import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEGACY_THEME_MODES, normalizeThemeMode, THEME_MODE_VALUES } from "./themes.js";

describe("theme preference migration", () => {
  it("preserves explicit supported choices including System and Light", () => {
    for (const theme of THEME_MODE_VALUES) expect(normalizeThemeMode(theme)).toBe(theme);
  });

  it("maps retired themes without changing their light or dark mode", () => {
    expect(normalizeThemeMode("contrast-light")).toBe("light");
    expect(normalizeThemeMode("contrast-dark")).toBe("dark");
    expect(normalizeThemeMode("index-light")).toBe("reader-light");
    expect(normalizeThemeMode("ember-noir")).toBe("reader-dark");
    expect(normalizeThemeMode("tide-light")).toBe("light");
    expect(normalizeThemeMode("signal-dark")).toBe("dark");
    expect(normalizeThemeMode("usa")).toBe("dark");
    expect(normalizeThemeMode("openai-pride")).toBe("dark");
    for (const replacement of Object.values(LEGACY_THEME_MODES)) {
      expect(THEME_MODE_VALUES).toContain(replacement);
    }
  });

  it("keeps the database migration aligned with canonical preferences and legacy mappings", () => {
    const migration = readFileSync(new URL("../../../db/migrations/186_remove_high_contrast_theme.sql", import.meta.url), "utf8");
    const check = migration.slice(migration.indexOf("CHECK (theme_preference IN"));
    const databaseThemes = [...check.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    expect(databaseThemes.sort()).toEqual([...THEME_MODE_VALUES].sort());
    for (const [oldTheme, newTheme] of Object.entries(LEGACY_THEME_MODES)) {
      expect(migration).toContain(`WHEN '${oldTheme}' THEN '${newTheme}'`);
    }
    expect(migration).toContain("SET DEFAULT 'dark'");
  });

  it("rejects unknown values and inherited object properties", () => {
    for (const value of [null, undefined, {}, "", "toString", "__proto__", "unknown"]) {
      expect(normalizeThemeMode(value)).toBeUndefined();
    }
  });
});
