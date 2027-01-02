import fs from "node:fs";
import { createRequire } from "node:module";

const DEFAULT_BROWSER_NAME = "chromium";
const DEFAULT_BROWSER_ROOT = "/ms-playwright";
const require = createRequire(import.meta.url);

export function ensurePlaywrightBrowsersPath() {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) {
    return process.env.PLAYWRIGHT_BROWSERS_PATH;
  }
  if (fs.existsSync(DEFAULT_BROWSER_ROOT)) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = DEFAULT_BROWSER_ROOT;
    return DEFAULT_BROWSER_ROOT;
  }
  return DEFAULT_BROWSER_ROOT;
}

export function resolvePlaywrightBrowserExecutable(browserName = DEFAULT_BROWSER_NAME) {
  ensurePlaywrightBrowsersPath();
  const playwright = require("playwright");
  const browserType = playwright[browserName];
  if (!browserType || typeof browserType.executablePath !== "function") {
    throw new Error(`Unsupported Playwright browser "${browserName}".`);
  }
  return browserType.executablePath() ?? null;
}

export function ensurePlaywrightBrowserInstalled(browserName = DEFAULT_BROWSER_NAME) {
  const browserRoot = ensurePlaywrightBrowsersPath();
  const executablePath = resolvePlaywrightBrowserExecutable(browserName);

  if (!executablePath || !fs.existsSync(executablePath)) {
    const installCommand = "PLAYWRIGHT_BROWSERS_PATH=/ms-playwright ./node_modules/.bin/playwright install chromium";
    throw new Error(
      `Bundled Playwright ${browserName} is not installed. Expected a browser under ${browserRoot}. Rebuild the sandbox runtime image and ensure it runs: ${installCommand}`
    );
  }

  return {
    browserName,
    browserRoot,
    executablePath
  };
}
