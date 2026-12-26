import { beforeEach, describe, expect, it, vi } from "vitest";

const { requestMock, closeGracefullyMock, cleanupAndSyncMock, queryMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  closeGracefullyMock: vi.fn(async () => undefined),
  cleanupAndSyncMock: vi.fn(async () => undefined),
  queryMock: vi.fn()
}));

vi.mock("../../lib/db.js", () => ({
  query: queryMock
}));

vi.mock("../agy-acp/acp-jsonrpc-client.js", () => ({
  AcpJsonRpcClient: vi.fn(function MockAcpClient() {
    return {
      request: requestMock,
      closeGracefully: closeGracefullyMock
    };
  })
}));

vi.mock("../agy-acp/agy-profile-dir.js", () => ({
  hydrateAgyProfileById: vi.fn(async () => ({
    homeDir: "/tmp/agy-home",
    cwdDir: "/tmp/agy-cwd",
    logFilePath: "/tmp/agy.log",
    cleanupAndSync: cleanupAndSyncMock
  }))
}));

import { sendAntigravityActivationRequest } from "./antigravity-request.js";

describe("sendAntigravityActivationRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockResolvedValue({
      rows: [{
        model_metadata_json: {
          "agy-4-neon-medium": {
            type: "agy_acp",
            agy_model: "gemini-4-neon",
            agy_thinking_level: "medium"
          }
        }
      }]
    });
  });

  it("maps platform model aliases to agy_model and agy_thinking_level from platform_settings", async () => {
    requestMock.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === "session/new") {
        return {
          sessionId: "sess-1",
          configOptions: [
            { id: "model", currentValue: "gemini-other", options: [{ value: "gemini-4-neon" }, { value: "gemini-other" }] },
            { id: "thought_level", currentValue: "high", options: [{ value: "low" }, { value: "medium" }, { value: "high" }] }
          ]
        };
      }
      if (method === "session/set_config_option" && params.configId === "model") {
        return {
          configOptions: [
            { id: "model", currentValue: "gemini-4-neon", options: [{ value: "gemini-4-neon" }] },
            { id: "thought_level", currentValue: "high", options: [{ value: "medium" }, { value: "high" }] }
          ]
        };
      }
      return {};
    });

    await sendAntigravityActivationRequest(["cred-1"], "agy-4-neon-medium");

    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      "session/set_config_option",
      { sessionId: "sess-1", configId: "model", value: "gemini-4-neon" },
      expect.any(Number)
    );
    expect(requestMock).toHaveBeenCalledWith(
      "session/set_config_option",
      { sessionId: "sess-1", configId: "thought_level", value: "medium" },
      expect.any(Number)
    );
    expect(requestMock).toHaveBeenCalledWith(
      "session/prompt",
      { sessionId: "sess-1", prompt: [{ type: "text", text: "Reply with OK." }] },
      expect.any(Number)
    );
    expect(cleanupAndSyncMock).toHaveBeenCalledWith(expect.objectContaining({ lastError: null }));
  });

  it("skips redundant set_config_option calls when model and thought_level are already active", async () => {
    requestMock.mockImplementation(async (method: string) => {
      if (method === "session/new") {
        return {
          sessionId: "sess-2",
          configOptions: [
            { id: "model", currentValue: "gemini-4-neon", options: [{ value: "gemini-4-neon" }] },
            { id: "thought_level", currentValue: "medium", options: [{ value: "medium" }] }
          ]
        };
      }
      return {};
    });

    await sendAntigravityActivationRequest(["cred-1"], "agy-4-neon-medium");

    const setCalls = requestMock.mock.calls.filter(([method]) => method === "session/set_config_option");
    expect(setCalls).toHaveLength(0);
  });

  it("keeps raw ACP model IDs working when no platform metadata entry matches", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ model_metadata_json: {} }] });
    requestMock.mockImplementation(async (method: string) => {
      if (method === "session/new") {
        return {
          sessionId: "sess-3",
          configOptions: [
            { id: "model", currentValue: "other", options: [{ value: "gemini-4-neon" }] }
          ]
        };
      }
      return {};
    });

    await sendAntigravityActivationRequest(["cred-1"], "gemini-4-neon");

    expect(requestMock).toHaveBeenCalledWith(
      "session/set_config_option",
      { sessionId: "sess-3", configId: "model", value: "gemini-4-neon" },
      expect.any(Number)
    );
  });
});
