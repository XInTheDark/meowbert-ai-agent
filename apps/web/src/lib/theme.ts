import { THEME_MODE_VALUES, ThemeMode } from "./types";
export { normalizeThemeMode } from "@meowbert/shared/themes";

export type ThemeGroup = "Everyday" | "Comfort" | "Code" | "AI-inspired";
export type ExplicitTheme = Exclude<ThemeMode, "system">;

/** A theme as people pick it: one name, with a light mode, a dark mode, or both. */
export interface ThemeFamily {
  id: string;
  label: string;
  group: ThemeGroup;
  description: string;
  light?: ExplicitTheme;
  dark?: ExplicitTheme;
}

export const THEME_GROUPS: ThemeGroup[] = ["Everyday", "Comfort", "Code", "AI-inspired"];

export const THEME_FAMILIES: ThemeFamily[] = [
  { id: "meowbert", label: "Meowbert", group: "Everyday", description: "Quiet neutrals for all-day work.", light: "light", dark: "dark" },
  { id: "google", label: "Google", group: "Everyday", description: "Material tones and rounded controls.", light: "google-classic", dark: "google-dark" },
  { id: "midnight", label: "Midnight", group: "Comfort", description: "True black with a warm accent for night.", dark: "midnight" },
  { id: "contrast", label: "High contrast", group: "Comfort", description: "Strong text and solid edges.", light: "contrast-light", dark: "contrast-dark" },
  { id: "reader", label: "Reader", group: "Comfort", description: "Serif text for long reports.", light: "reader-light", dark: "reader-dark" },
  { id: "viber", label: "Viber", group: "Code", description: "Terminal look for coding sessions.", dark: "viber" },
  { id: "github", label: "GitHub", group: "Code", description: "Familiar GitHub colors.", light: "github-light", dark: "github-dark" },
  { id: "gruvbox", label: "Gruvbox", group: "Code", description: "Warm retro editor colors.", light: "gruvbox-light", dark: "gruvbox-dark" },
  { id: "rose-pine", label: "Rosé Pine", group: "Code", description: "Soft, muted contrast.", light: "rose-pine-dawn", dark: "rose-pine-moon" },
  { id: "dracula", label: "Dracula", group: "Code", description: "Purple editor classic.", dark: "dracula" },
  { id: "nord", label: "Nord", group: "Code", description: "Cool arctic blues.", light: "nord-light", dark: "nord" },
  { id: "solarized", label: "Solarized", group: "Code", description: "Low-glare terminal classic.", light: "solarized-light", dark: "solarized-dark" },
  { id: "tokyo", label: "Tokyo", group: "Code", description: "Night-city editor blues.", light: "tokyo-day", dark: "tokyo-night" },
  { id: "catppuccin", label: "Catppuccin", group: "Code", description: "Soft pastels.", light: "catppuccin-latte", dark: "catppuccin-mocha" },
  { id: "gpt", label: "GPT", group: "AI-inspired", description: "ChatGPT-style neutrals.", light: "gpt-light", dark: "gpt" },
  { id: "trash", label: "Trash", group: "AI-inspired", description: "Warm clay with serif replies.", light: "trash-light", dark: "trash" }
];

const familyByTheme = new Map<string, ThemeFamily>();
const darkThemes = new Set<string>();
for (const family of THEME_FAMILIES) {
  if (family.light) familyByTheme.set(family.light, family);
  if (family.dark) {
    familyByTheme.set(family.dark, family);
    darkThemes.add(family.dark);
  }
}

const supportedThemeSet = new Set<string>(THEME_MODE_VALUES);

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === "string" && supportedThemeSet.has(value);
}

export function isThemeDark(themeId: string): boolean {
  return familyByTheme.has(themeId) ? darkThemes.has(themeId) : true;
}

export function themeFamilyOf(themeId: string): ThemeFamily | undefined {
  return familyByTheme.get(themeId);
}

/** "Google Dark", "Midnight", or "System": how a saved choice reads in a button. */
export function themeLabel(mode: ThemeMode): string {
  const family = familyByTheme.get(mode);
  if (!family) return "System";
  if (!family.light || !family.dark) return family.label;
  return `${family.label} ${family.dark === mode ? "Dark" : "Light"}`;
}

function detectSystemTheme(): "light" | "dark" {
  const matchMedia =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia.bind(window)
      : typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia.bind(globalThis)
        : null;

  if (!matchMedia) {
    return "dark";
  }

  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveTheme(mode: ThemeMode): ExplicitTheme {
  if (mode === "system") {
    return detectSystemTheme();
  }
  return mode;
}

/** Paints the page in a theme without animating every color transition along the way. */
export function applyDocumentTheme(theme: ExplicitTheme): void {
  const root = document.documentElement;
  if (root.getAttribute("data-theme") === theme) return;
  root.classList.add("theme-switching");
  root.setAttribute("data-theme", theme);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
}
