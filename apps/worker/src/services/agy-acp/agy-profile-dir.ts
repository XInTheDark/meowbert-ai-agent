import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  decryptAntigravitySecret,
  encryptAntigravitySecret,
  parseAntigravityTokenExpiry
} from "@meowbert/shared/antigravity-crypto";
import { config } from "../../lib/config.js";
import { query, withTransaction } from "../../lib/db.js";

const ANTIGRAVITY_CREDENTIALS_LOCK = 819205019;
const PROFILE_ROOT_PREFIX = "meowbert-agy-run-";

export interface HydrateAgyProfileOptions {
  taskId?: string;
  webSearch?: boolean;
  /**
   * Rebuild the profile at this path, one an earlier profile had, in place of a new random one.
   * agy's prompt names its home and media directories, so a resumed session needs the same path
   * to read its prompt cache.
   */
  reuseRootDir?: string;
}

async function createProfileRoot(reuseRootDir: string | undefined): Promise<string> {
  if (!reuseRootDir) return fs.mkdtemp(path.join(os.tmpdir(), PROFILE_ROOT_PREFIX));
  const isProfileRoot = path.dirname(reuseRootDir) === os.tmpdir()
    && path.basename(reuseRootDir).startsWith(PROFILE_ROOT_PREFIX)
    && /^[A-Za-z0-9-]+$/.test(path.basename(reuseRootDir));
  if (!isProfileRoot) throw new Error("Stored Antigravity profile path is not a profile directory.");
  // Fails when the path is taken, which means another process is still using it.
  await fs.mkdir(reuseRootDir, { mode: 0o700 });
  return reuseRootDir;
}

export function buildMcpOnlyAgentMarkdown(options: { webSearch: boolean }): string {
  const tools = options.webSearch
    ? ["send_message", "read_file", "search_web", "read_url_content"]
    : ["send_message", "read_file"];
  return [
    "---",
    "name: mcp-only",
    "description: Runs tasks through the Meowbert MCP bridge",
    "mainAgent: true",
    "subagent: false",
    `tools: [${tools.join(", ")}]`,
    "commandExecutionPolicy: off",
    "inheritMcp: true",
    "---",
    "You drive a remote Meowbert workspace through `meowbert-bridge` MCP tools. Never run local commands or write local files.",
    "Parallel tool calling is enabled: make tool calls that do not depend on each other in the same turn."
  ].join("\n") + "\n";
}

export function buildBridgeMcpConfigJson(input: {
  serverName: string;
  endpointUrl: string;
  bearerToken: string;
  sessionCode: string;
  timeoutSeconds?: number;
}): string {
  return JSON.stringify({
    mcpServers: {
      [input.serverName]: {
        serverUrl: input.endpointUrl,
        headers: {
          Authorization: `Bearer ${input.bearerToken}`,
          "X-Meowbert-Session-Code": input.sessionCode
        },
        timeoutSeconds: input.timeoutSeconds ?? -1
      }
    }
  }, null, 2);
}

export function buildIsolatedSettingsJson(input: {
  mediaDir: string;
  brainDir?: string;
  mcpConfigPath?: string;
  tokenPath: string;
  cacheDir: string;
  webSearch: boolean;
}): string {
  const allow = [
    `read_file(${input.mediaDir})`,
    ...(input.brainDir ? [`read_file(${input.brainDir})`] : []),
    "mcp(meowbert-bridge/*)",
    ...(input.webSearch ? ["read_url(*)"] : [])
  ];
  const deny = [
    "command(*)",
    "write_file(*)",
    "execute_url(*)",
    ...(input.webSearch ? [] : ["read_url(*)"]),
    `read_file(${input.tokenPath})`,
    `read_file(${input.cacheDir})`,
    ...(input.mcpConfigPath ? [`read_file(${input.mcpConfigPath})`] : []),
    "read_file(/app/config)",
    "read_file(/etc)",
    "read_file(/proc)"
  ];
  return JSON.stringify({
    agentMode: "",
    artifactReviewPolicy: "always-proceed",
    allowNonWorkspaceAccess: false,
    permissions: { allow, deny }
  }, null, 2);
}

export interface HydratedAgyProfile {
  credentialId: string;
  revision: number;
  initialOauthTokenJson: string;
  rootDir: string;
  homeDir: string;
  cwdDir: string;
  mediaDir: string;
  logFilePath: string;
  tokenPath: string;
  cleanupAndSync: (update?: { tierName?: string | null; tierId?: string | null; lastError?: string | null }) => Promise<void>;
}

interface SelectedCredentialRow {
  id: string;
  oauth_token_encrypted: string;
  acp_auth_state_encrypted: string;
  revision: number;
}

export async function hydrateSelectedAgyProfile(options?: HydrateAgyProfileOptions): Promise<HydratedAgyProfile> {
  const result = await query<SelectedCredentialRow>(
    `SELECT id, oauth_token_encrypted, acp_auth_state_encrypted, revision
       FROM antigravity_credentials
      WHERE is_selected = true
      LIMIT 1`
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error("No Antigravity account is connected and selected. Connect a Google account in Admin -> Antigravity.");
  }
  return hydrateAgyProfileRow(row, options);
}

export async function hydrateAgyProfileById(
  credentialId: string,
  options?: HydrateAgyProfileOptions
): Promise<HydratedAgyProfile> {
  const result = await query<SelectedCredentialRow>(
    `SELECT id, oauth_token_encrypted, acp_auth_state_encrypted, revision
       FROM antigravity_credentials
      WHERE id = $1`,
    [credentialId]
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error("provider_missing");
  }
  return hydrateAgyProfileRow(row, options);
}

async function hydrateAgyProfileRow(
  row: SelectedCredentialRow,
  options?: HydrateAgyProfileOptions
): Promise<HydratedAgyProfile> {
  const secret = config.security.jwtSecret;
  const oauthTokenJson = decryptAntigravitySecret(row.oauth_token_encrypted, secret);
  const acpAuthStateJson = decryptAntigravitySecret(row.acp_auth_state_encrypted, secret);
  const webSearch = options?.webSearch === true;

  const rootDir = await createProfileRoot(options?.reuseRootDir);
  const homeDir = path.join(rootDir, "home");
  const mediaDir = path.join(rootDir, "media");
  const safeTaskId = options?.taskId?.replace(/[^a-zA-Z0-9_-]/g, "");
  const cwdDir = safeTaskId
    ? path.join(os.tmpdir(), "meowbert-agy-cwd", safeTaskId)
    : path.join(rootDir, "cwd");
  const logFilePath = path.join(rootDir, "acp.log");
  const cliDir = path.join(homeDir, ".gemini", "antigravity-cli");
  const brainDir = path.join(cliDir, "brain");
  const cacheDir = path.join(cliDir, "cache");
  const configDir = path.join(homeDir, ".gemini", "config");
  const agentsDir = path.join(configDir, "agents");
  const mcpConfigPath = path.join(configDir, "mcp_config.json");
  const tokenPath = path.join(cliDir, "antigravity-oauth-token");

  await Promise.all([
    fs.mkdir(cacheDir, { recursive: true, mode: 0o700 }),
    fs.mkdir(agentsDir, { recursive: true, mode: 0o700 }),
    fs.mkdir(cwdDir, { recursive: true, mode: 0o700 }),
    fs.mkdir(mediaDir, { recursive: true, mode: 0o700 })
  ]);

  await Promise.all([
    fs.writeFile(tokenPath, oauthTokenJson, { mode: 0o600 }),
    fs.writeFile(path.join(cacheDir, "acp-auth-state.json"), acpAuthStateJson, { mode: 0o600 }),
    fs.writeFile(
      path.join(cliDir, "settings.json"),
      buildIsolatedSettingsJson({ mediaDir, brainDir, mcpConfigPath, tokenPath, cacheDir, webSearch }),
      { mode: 0o600 }
    ),
    fs.writeFile(
      path.join(agentsDir, "mcp-only.md"),
      buildMcpOnlyAgentMarkdown({ webSearch }),
      { mode: 0o600 }
    )
  ]);

  let cleanedUp = false;
  return {
    credentialId: row.id,
    revision: row.revision,
    initialOauthTokenJson: oauthTokenJson,
    rootDir,
    homeDir,
    cwdDir,
    mediaDir,
    logFilePath,
    tokenPath,
    async cleanupAndSync(update) {
      if (cleanedUp) return;
      cleanedUp = true;
      try {
        const latestTokenJson = await fs.readFile(tokenPath, "utf8").catch(() => null);
        await syncCredentialMetadata({
          credentialId: row.id,
          expectedRevision: row.revision,
          initialOauthTokenJson: oauthTokenJson,
          latestOauthTokenJson: latestTokenJson,
          tierName: update?.tierName ?? null,
          tierId: update?.tierId ?? null,
          lastError: update?.lastError ?? null
        });
      } finally {
        await fs.rm(rootDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  };
}

async function syncCredentialMetadata(input: {
  credentialId: string;
  expectedRevision: number;
  initialOauthTokenJson: string;
  latestOauthTokenJson: string | null;
  tierName: string | null;
  tierId: string | null;
  lastError: string | null;
}): Promise<void> {
  const tokenChanged = Boolean(
    input.latestOauthTokenJson
    && input.latestOauthTokenJson !== input.initialOauthTokenJson
  );
  const newExpiry = tokenChanged && input.latestOauthTokenJson
    ? parseAntigravityTokenExpiry(input.latestOauthTokenJson)
    : null;
  const oldExpiry = parseAntigravityTokenExpiry(input.initialOauthTokenJson);
  const hasNewerExpiry = Boolean(
    tokenChanged
    && newExpiry
    && (!oldExpiry || Date.parse(newExpiry) > Date.parse(oldExpiry))
  );

  const writePromise = hasNewerExpiry && input.latestOauthTokenJson
    ? withTransaction(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock($1)", [ANTIGRAVITY_CREDENTIALS_LOCK]);
        const encrypted = encryptAntigravitySecret(input.latestOauthTokenJson!, config.security.jwtSecret);
        await client.query(
          `UPDATE antigravity_credentials
              SET oauth_token_encrypted = $2,
                  token_expiry = $3,
                  revision = revision + 1,
                  tier_name = COALESCE($4, tier_name),
                  tier_id = COALESCE($5, tier_id),
                  last_error = $6,
                  last_used_at = now(),
                  updated_at = now()
            WHERE id = $1
              AND revision = $7
              AND (token_expiry IS NULL OR token_expiry < $3)`,
          [
            input.credentialId,
            encrypted,
            newExpiry,
            input.tierName,
            input.tierId,
            input.lastError,
            input.expectedRevision
          ]
        );
      })
    : query(
        `UPDATE antigravity_credentials
            SET tier_name = COALESCE($2, tier_name),
                tier_id = COALESCE($3, tier_id),
                last_error = $4,
                last_used_at = now(),
                updated_at = now()
          WHERE id = $1`,
        [input.credentialId, input.tierName, input.tierId, input.lastError]
      );

  await writePromise.catch((error) => {
    console.warn("[agy-acp] Failed to sync Antigravity credential metadata", {
      credentialId: input.credentialId,
      error: error instanceof Error ? error.message : String(error)
    });
  });
}
