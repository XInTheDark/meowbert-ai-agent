import {
  normalizeAntigravityRotationSettings,
  resolveAgyAcpConfigForModel,
  type AgyAcpModelConfig
} from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { AcpJsonRpcClient } from "../agy-acp/acp-jsonrpc-client.js";
import { extractAgyTierMeta, isConfigOptionCurrentValue, matchConfigOptionValue } from "../agy-acp/agy-acp-protocol.js";
import { hydrateAgyProfileById } from "../agy-acp/agy-profile-dir.js";
import { scheduleQuickQuotaRefresh } from "../agy-acp/agy-quota-refresh.js";

const ACTIVATION_TIMEOUT_MS = 45_000;

async function loadPlatformActivationSettings(): Promise<{
  modelMetadata: unknown;
  maxConcurrentAccounts: number | null;
}> {
  const result = await query<{ model_metadata_json: unknown; antigravity_rotation_json?: unknown }>(
    "SELECT model_metadata_json, antigravity_rotation_json FROM platform_settings WHERE id = 1"
  );
  const row = result.rows[0];
  const rotation = normalizeAntigravityRotationSettings(row?.antigravity_rotation_json);
  return {
    modelMetadata: row?.model_metadata_json ?? null,
    maxConcurrentAccounts: rotation.enabled ? rotation.maxConcurrentAccounts : null
  };
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number | null,
  worker: (item: T) => Promise<void>
): Promise<PromiseSettledResult<void>[]> {
  if (limit === null || limit >= items.length) {
    return Promise.allSettled(items.map(worker));
  }
  const results = new Array<PromiseSettledResult<void>>(items.length);
  let cursor = 0;
  const concurrency = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        await worker(items[index]);
        results[index] = { status: "fulfilled", value: undefined };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }));
  return results;
}

async function applyActivationOptions(
  client: AcpJsonRpcClient,
  sessionId: string,
  initialConfigOptions: unknown,
  agyConfig: AgyAcpModelConfig
): Promise<void> {
  let configOptions = initialConfigOptions;
  if (agyConfig.agyModel) {
    const matchedModel = matchConfigOptionValue(configOptions, "model", agyConfig.agyModel) ?? agyConfig.agyModel;
    if (!isConfigOptionCurrentValue(configOptions, "model", matchedModel)) {
      const updated = await client.request<Record<string, unknown>>(
        "session/set_config_option",
        { sessionId, configId: "model", value: matchedModel },
        ACTIVATION_TIMEOUT_MS
      );
      if (updated?.configOptions) configOptions = updated.configOptions;
    }
  }

  if (agyConfig.agyThinkingLevel) {
    const matchedThought = matchConfigOptionValue(configOptions, "thought_level", agyConfig.agyThinkingLevel);
    if (matchedThought && !isConfigOptionCurrentValue(configOptions, "thought_level", matchedThought)) {
      await client.request(
        "session/set_config_option",
        { sessionId, configId: "thought_level", value: matchedThought },
        ACTIVATION_TIMEOUT_MS
      );
    }
  }
}

async function pingSingleAntigravityAccount(credentialId: string, agyConfig: AgyAcpModelConfig): Promise<void> {
  const profile = await hydrateAgyProfileById(credentialId);
  let client: AcpJsonRpcClient | null = null;
  let sessionId: string | null = null;
  let tierName: string | null = null;
  let tierId: string | null = null;
  let lastError: string | null = null;

  try {
    client = new AcpJsonRpcClient({
      command: process.env.MEOWBERT_AGY_BIN?.trim() || "agy",
      args: [
        "acp",
        "--process-per-session",
        "--agent", "mcp-only",
        "--include-default-customizations=false",
        "--dangerously-skip-permissions",
        "--disable-telemetry",
        "--log-file", profile.logFilePath
      ],
      cwd: profile.cwdDir,
      env: { ...process.env, HOME: profile.homeDir, AGY_CLI_DISABLE_AUTO_UPDATE: "true" }
    });

    await client.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "meowbert", version: "1.0.0" },
      clientCapabilities: {}
    }, ACTIVATION_TIMEOUT_MS);

    const created = await client.request<Record<string, unknown>>("session/new", {
      cwd: profile.cwdDir,
      mcpServers: []
    }, ACTIVATION_TIMEOUT_MS);
    sessionId = typeof created.sessionId === "string" ? created.sessionId : null;
    if (!sessionId) throw new Error("missing_result");

    const tier = extractAgyTierMeta(created);
    tierName = tier.tierName;
    tierId = tier.tierId;

    await applyActivationOptions(client, sessionId, created.configOptions, agyConfig);

    await client.request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: "Reply with OK." }]
    }, ACTIVATION_TIMEOUT_MS);
    await scheduleQuickQuotaRefresh(credentialId, { delaySeconds: 15, force: true }).catch(() => undefined);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (client) {
      await client.closeGracefully(sessionId).catch(() => undefined);
    }
    await profile.cleanupAndSync({ tierName, tierId, lastError });
  }
}

export async function sendAntigravityActivationRequest(
  credentialIds: string[],
  model: string,
  options?: { modelMetadata?: unknown; maxConcurrentAccounts?: number | null }
): Promise<void> {
  if (credentialIds.length === 0) throw new Error("provider_missing");
  const loaded = options && "modelMetadata" in options && "maxConcurrentAccounts" in options
    ? { modelMetadata: options.modelMetadata, maxConcurrentAccounts: options.maxConcurrentAccounts ?? null }
    : await loadPlatformActivationSettings();
  const modelMetadata = options && "modelMetadata" in options ? options.modelMetadata : loaded.modelMetadata;
  const maxConcurrentAccounts = options && "maxConcurrentAccounts" in options
    ? (options.maxConcurrentAccounts ?? null)
    : loaded.maxConcurrentAccounts;
  const agyConfig = resolveAgyAcpConfigForModel(model, modelMetadata);
  const results = await runWithConcurrency(
    credentialIds,
    maxConcurrentAccounts,
    (credentialId) => pingSingleAntigravityAccount(credentialId, agyConfig)
  );
  const failed = results.filter((entry): entry is PromiseRejectedResult => entry.status === "rejected");
  if (failed.length > 0) {
    throw new Error(`antigravity_partial_failure:${failed.length}/${credentialIds.length}`);
  }
}
