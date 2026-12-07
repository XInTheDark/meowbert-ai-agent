/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThemeMode } from "../lib/types";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const savedThemes = new Map<string, string>();
const patches: Array<{ token: string; theme: string }> = [];
let pendingLoads: Array<() => void> = [];

vi.mock("../lib/api", () => ({
  createApiClient: (token: string) => ({
    get: () => new Promise((resolve) => {
      pendingLoads.push(() => resolve({ user: { theme_preference: savedThemes.get(token) ?? null } }));
    }),
    patch: (_path: string, body: { themePreference: string }) => {
      patches.push({ token, theme: body.themePreference });
      return Promise.resolve({});
    }
  })
}));
vi.mock("../lib/brand", () => ({ syncThemeBranding: () => undefined }));

const { useThemePreference } = await import("./useThemePreference");

let root: Root;
let current: { themeMode: ThemeMode; setThemeMode: (mode: ThemeMode) => void };

function Probe(props: { token: string | null }) {
  current = useThemePreference({ token: props.token, serverBaseUrl: "http://server" });
  return null;
}

async function render(token: string | null): Promise<void> {
  await act(async () => root.render(<Probe token={token} />));
}

async function finishLoads(): Promise<void> {
  await act(async () => {
    const loads = pendingLoads;
    pendingLoads = [];
    loads.forEach((load) => load());
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  });
  savedThemes.clear();
  patches.length = 0;
  pendingLoads = [];
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useThemePreference", () => {
  it("adopts the account's theme and does not write it back", async () => {
    savedThemes.set("ada", "gruvbox-dark");
    await render("ada");
    await finishLoads();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(current.themeMode).toBe("gruvbox-dark");
    expect(patches).toEqual([]);
  });

  it("saves only the last of several quick changes", async () => {
    await render("ada");
    await finishLoads();
    for (const theme of ["nord", "dracula", "viber"] as ThemeMode[]) {
      await act(async () => current.setThemeMode(theme));
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(patches).toEqual([{ token: "ada", theme: "viber" }]);
  });

  it("never saves the theme on screen to a newly signed-in account before its own theme loads", async () => {
    await render("ada");
    await finishLoads();
    await act(async () => current.setThemeMode("midnight"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    patches.length = 0;

    savedThemes.set("grace", "reader-light");
    await render("grace");
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(patches).toEqual([]);
  });
});
