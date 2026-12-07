export const THEME_MODE_VALUES = [
  "system",
  "light",
  "dark",
  "google-classic",
  "google-dark",
  "midnight",
  "reader-light",
  "reader-dark",
  "viber",
  "github-light",
  "github-dark",
  "gruvbox-light",
  "gruvbox-dark",
  "rose-pine-dawn",
  "rose-pine-moon",
  "dracula",
  "nord-light",
  "nord",
  "solarized-light",
  "solarized-dark",
  "tokyo-day",
  "tokyo-night",
  "catppuccin-latte",
  "catppuccin-mocha",
  "gpt-light",
  "gpt",
  "trash-light",
  "trash"
] as const;

export type ThemeMode = (typeof THEME_MODE_VALUES)[number];

/** Canonical replacements for saved preferences from retired themes. */
export const LEGACY_THEME_MODES: Readonly<Record<string, ThemeMode>> = {
  "contrast-light": "light",
  "contrast-dark": "dark",
  "openai-pride": "dark",
  "usa": "dark",
  "index-light": "reader-light",
  "index-dark": "reader-dark",
  "linen": "reader-light",
  "sunset-light": "reader-light",
  "rose-dawn": "reader-light",
  "copper-slate-light": "reader-light",
  "linen-dark": "reader-dark",
  "sunset": "reader-dark",
  "rose-dusk": "reader-dark",
  "ember-noir": "reader-dark",
  "copper-slate": "reader-dark",
  "tide-light": "light",
  "signal-light": "light",
  "moonlit-garden-light": "light",
  "jade-paper": "light",
  "moss-studio": "light",
  "aurora-light": "light",
  "alpine-frost": "light",
  "blueprint-light": "light",
  "graphite": "light",
  "tide-dark": "dark",
  "signal-dark": "dark",
  "moonlit-garden": "dark",
  "jade-night": "dark",
  "moss-studio-dark": "dark",
  "aurora": "dark",
  "alpine-night": "dark",
  "blueprint": "dark",
  "graphite-dark": "dark"
};

const themeModes = new Set<string>(THEME_MODE_VALUES);

export function normalizeThemeMode(value: unknown): ThemeMode | undefined {
  if (typeof value !== "string") return undefined;
  if (themeModes.has(value)) return value as ThemeMode;
  return Object.hasOwn(LEGACY_THEME_MODES, value) ? LEGACY_THEME_MODES[value] : undefined;
}
