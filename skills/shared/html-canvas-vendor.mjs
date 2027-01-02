import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHARED_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SHARED_DIR, "../..");
const BUNDLED_VENDOR_DIR = path.resolve(SHARED_DIR, "../html-canvas/assets/vendor");

const VENDOR_CATALOG = {
  echarts: {
    fileName: "echarts.min.js",
    nodeModulesRelPath: "node_modules/echarts/dist/echarts.min.js"
  },
  lucide: {
    fileName: "lucide.min.js",
    nodeModulesRelPath: "node_modules/lucide/dist/umd/lucide.min.js"
  }
};

export const AVAILABLE_VENDOR_LIBS = Object.keys(VENDOR_CATALOG);

async function resolveVendorSourcePath(vendorName) {
  const spec = VENDOR_CATALOG[vendorName];
  if (!spec) {
    throw new Error(`Unsupported vendor library "${vendorName}". Available: ${AVAILABLE_VENDOR_LIBS.join(", ")}.`);
  }

  const candidates = [
    path.join(BUNDLED_VENDOR_DIR, spec.fileName),
    path.join(REPO_ROOT, spec.nodeModulesRelPath)
  ];

  for (const candidate of candidates) {
    const stat = await fs.stat(candidate).catch(() => null);
    if (stat?.isFile()) {
      return { sourcePath: candidate, fileName: spec.fileName };
    }
  }

  throw new Error(`Vendor bundle for "${vendorName}" was not found. Checked: ${candidates.join(", ")}.`);
}

export async function copyVendorLibraries(vendorNames, targetDir) {
  const uniqueNames = Array.from(new Set((vendorNames ?? []).filter(Boolean)));
  if (uniqueNames.length === 0) {
    return [];
  }

  await fs.mkdir(targetDir, { recursive: true });
  const copiedPaths = [];
  for (const name of uniqueNames) {
    const { sourcePath, fileName } = await resolveVendorSourcePath(name);
    const destPath = path.join(targetDir, fileName);
    await fs.copyFile(sourcePath, destPath);
    copiedPaths.push(destPath);
  }
  return copiedPaths;
}
