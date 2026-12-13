import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn()
}));

vi.mock("../../lib/db.js", () => ({
  query: queryMock
}));

import {
  getAdminSettings,
  getDebugMode,
  invalidateAdminSettingsCache,
  updateAdminSettings
} from "./admin-settings.js";

function settingsRow(debugMode = false) {
  return {
    allow_user_signup: true,
    require_admin_signup_approval: false,
    enable_forgot_password: false,
    require_email_verification_on_signup: false,
    enable_prompt_caching: true,
    debug_mode: debugMode,
    default_free_message_limit: null,
    max_task_run_retries: 2,
    task_scheduler_json: null,
    usage_rate_multiplier: 1,
    model_metadata_json: null,
    model_routers_json: null,
    agent_presets_json: null,
    specialized_models_json: null,
    model_slider_agent_ids_json: null,
    idle_compaction_mode: "off",
    idle_compaction_delay_seconds: null,
    cachebeat_json: null
  };
}

describe("admin-settings cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateAdminSettingsCache();
  });

  it("caches getAdminSettings and serves getDebugMode from the warm cache without a second query", async () => {
    queryMock.mockResolvedValueOnce({ rows: [settingsRow(true)], rowCount: 1 });

    const first = await getAdminSettings();
    const second = await getAdminSettings();
    const debugMode = await getDebugMode();

    expect(first.debugMode).toBe(true);
    expect(second).toBe(first);
    expect(debugMode).toBe(true);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it("bypasses the cache when an explicit transaction client is provided", async () => {
    queryMock.mockResolvedValueOnce({ rows: [settingsRow(false)], rowCount: 1 });
    await getAdminSettings();

    const clientQuery = vi.fn().mockResolvedValueOnce({ rows: [settingsRow(true)], rowCount: 1 });
    const client = { query: clientQuery } as unknown as PoolClient;

    const transactional = await getAdminSettings(client);
    expect(transactional.debugMode).toBe(true);
    expect(clientQuery).toHaveBeenCalledTimes(1);
  });

  it("immediately refreshes both caches on updateAdminSettings", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [settingsRow(false)], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [settingsRow(true)], rowCount: 1 });

    const initial = await getAdminSettings();
    expect(initial.debugMode).toBe(false);

    await updateAdminSettings({ ...initial, debugMode: true });

    expect(await getDebugMode()).toBe(true);
    expect((await getAdminSettings()).debugMode).toBe(true);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });
});
