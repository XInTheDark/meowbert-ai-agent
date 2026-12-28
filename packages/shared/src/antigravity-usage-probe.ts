import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AntigravityCredentialUsageResult } from "./antigravity.js";
import { parseAntigravityUsageOutput } from "./antigravity-usage-parser.js";

export const ANTIGRAVITY_PROBE_TIMEOUT_MS = 25_000;

export interface AntigravityProbeSecrets {
  oauthTokenJson: string;
  acpAuthStateJson: string;
}

export function resolveAgyBinary(): string {
  return process.env.MEOWBERT_AGY_BIN?.trim() || "agy";
}

/** Runs a short agy command in a throwaway home directory signed in as one account. */
export async function withAntigravityProbeProfile<T>(
  secrets: AntigravityProbeSecrets,
  fn: (homeDir: string, cwdDir: string) => Promise<T>
): Promise<T> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-agy-probe-"));
  try {
    const homeDir = path.join(rootDir, "home");
    const cwdDir = path.join(rootDir, "cwd");
    const cliDir = path.join(homeDir, ".gemini", "antigravity-cli");
    const cacheDir = path.join(cliDir, "cache");
    await fs.mkdir(cacheDir, { recursive: true, mode: 0o700 });
    await fs.mkdir(cwdDir, { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(cliDir, "antigravity-oauth-token"), secrets.oauthTokenJson, { mode: 0o600 });
    await fs.writeFile(path.join(cacheDir, "acp-auth-state.json"), secrets.acpAuthStateJson, { mode: 0o600 });
    return await fn(homeDir, cwdDir);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function runUsageCommand(homeDir: string, cwdDir: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(resolveAgyBinary(), ["usage", "--json"], {
      cwd: cwdDir,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        HOME: homeDir,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1"
      }
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timed out querying Antigravity usage."));
    }, ANTIGRAVITY_PROBE_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`Antigravity usage command failed (code ${code ?? "unknown"}): ${stderr.slice(0, 300)}`));
    });
  });
}

export async function probeAntigravityUsage(secrets: AntigravityProbeSecrets): Promise<AntigravityCredentialUsageResult> {
  return withAntigravityProbeProfile(secrets, async (homeDir, cwdDir) => {
    const stdout = await runUsageCommand(homeDir, cwdDir);
    try {
      return parseAntigravityUsageOutput(stdout);
    } catch (error) {
      throw new Error(`Failed to parse Antigravity usage output: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}
