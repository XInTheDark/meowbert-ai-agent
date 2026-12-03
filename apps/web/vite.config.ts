/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { resolveDesktopReleaseEnv } = require("../../config/desktop-release.cjs");
const desktopReleaseEnv = resolveDesktopReleaseEnv();

function normalizeAllowedHost(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  try {
    return new URL(trimmed).host;
  } catch {
    return trimmed.replace(/^https?:\/\//, "").split("/")[0] ?? null;
  }
}

function getAllowedHosts(): string[] {
  return [
    process.env.VITE_ALLOWED_HOSTS,
    process.env.SERVICE_FQDN_WEB,
    process.env.SERVICE_URL_WEB,
    process.env.COOLIFY_FQDN
  ]
    .flatMap((value) => (value ?? "").split(","))
    .map((host) => normalizeAllowedHost(host))
    .filter((host): host is string => Boolean(host));
}

const allowedHosts = getAllowedHosts();

// Libraries change far less often than the app, so they get their own files and stay cached when a
// release only touches app code. Math packages are left out: they would pull KaTeX, which loads on
// demand, into the first download.
const VENDOR_CHUNKS: Array<{ name: string; packages: RegExp }> = [
  { name: "vendor-react", packages: /node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\// },
  { name: "vendor-editor", packages: /node_modules\/(lexical|@lexical)\// },
  { name: "vendor-markdown", packages: /node_modules\/(react-markdown|unified|vfile|vfile-message|micromark(?!-extension-math)[^/]*|mdast-util-(?!math)[^/]*|remark-(parse|rehype|gfm)|property-information|hast-util-to-jsx-runtime)\// },
  { name: "vendor-schema", packages: /node_modules\/zod\// }
];

function vendorChunk(id: string): string | undefined {
  return VENDOR_CHUNKS.find((chunk) => chunk.packages.test(id))?.name;
}

export default defineConfig({
  plugins: [react()],
  test: {
    // Worker threads start faster than forked processes; no test needs its own process.
    pool: "threads",
    maxWorkers: "50%"
  },
  define: {
    "import.meta.env.VITE_DESKTOP_RELEASE_REPOSITORY": JSON.stringify(desktopReleaseEnv.env.VITE_DESKTOP_RELEASE_REPOSITORY),
    "import.meta.env.VITE_DESKTOP_RELEASES_PAGE_URL": JSON.stringify(desktopReleaseEnv.env.VITE_DESKTOP_RELEASES_PAGE_URL)
  },
  resolve: {
    alias: {
      "@meowbert/shared": path.resolve(__dirname, "../../packages/shared/src")
    }
  },
  build: {
    rollupOptions: {
      output: { manualChunks: vendorChunk }
    }
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts,
    fs: {
      allow: [path.resolve(__dirname, "../..")]
    }
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts
  }
});
