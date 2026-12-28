import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgeSession } from "@meowbert/run-executor/bridge/index";
import { AgyAcpDriver } from "./agy-acp-driver.js";
import { ensureWorkerBridgeHost, stopWorkerBridgeHost } from "./agy-bridge-host.js";
import { restoreAgyConversation } from "./agy-conversation-archive.js";
import {
  decideAcpPermission,
  isConfigOptionCurrentValue,
  parseAgyUsageCounts
} from "./agy-acp-protocol.js";
import {
  buildIsolatedSettingsJson,
  buildMcpOnlyAgentMarkdown,
  type HydratedAgyProfile
} from "./agy-profile-dir.js";

const LOAD_MCP_CONFIG_JS = `
const fs = require("node:fs");
const path = require("node:path");
function loadBridgeMcpServer() {
  const raw = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".gemini", "config", "mcp_config.json"), "utf8"));
  const entry = raw.mcpServers["meowbert-bridge"];
  if (!entry || entry.timeoutSeconds !== -1) throw new Error("Expected meowbert-bridge in mcp_config.json with timeoutSeconds=-1");
  return entry;
}
`;

const FAKE_ACP_SERVER_SCRIPT = `
${LOAD_MCP_CONFIG_JS}
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
let mcpServer = null;
let pendingPermission = null;
let sessionId = "s_test_1";
let stallMode = process.env.FAKE_ACP_STALL === "1";

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\\n");
}

async function callMcpTool(name, args) {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
  const res = await fetch(mcpServer.serverUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Math.floor(Math.random() * 100000),
      method: "tools/call",
      params: { name, arguments: args }
    })
  });
  return res.json();
}

function askPermission(toolName) {
  return new Promise((resolve) => {
    const reqId = "perm:" + toolName;
    pendingPermission = { id: reqId, resolve };
    send({
      jsonrpc: "2.0",
      id: reqId,
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: { toolCallId: "tc_" + toolName, name: toolName, status: "pending" },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" }
        ]
      }
    });
  });
}

rl.on("line", async (line) => {
  const msg = JSON.parse(line);
  if (pendingPermission && msg.id === pendingPermission.id) {
    const p = pendingPermission;
    pendingPermission = null;
    p.resolve(msg.result);
    return;
  }
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
  } else if (msg.method === "session/new") {
    if (!Array.isArray(msg.params.mcpServers) || msg.params.mcpServers.length !== 0) {
      throw new Error("Expected session/new mcpServers to be empty when configured via mcp_config.json");
    }
    mcpServer = loadBridgeMcpServer();
    const eager = msg.params._meta?.antigravity?.eagerMcpServers;
    if (!Array.isArray(eager) || !eager.includes("meowbert-bridge")) {
      throw new Error("Expected _meta.antigravity.eagerMcpServers to include meowbert-bridge");
    }
    if (process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE !== "1") {
      throw new Error("Expected AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1");
    }
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId,
        _meta: { antigravity: { tier: { name: "Pro", id: "pro-tier" } } },
        configOptions: [
          { id: "model", options: [{ value: "gemini-3.1-pro" }] },
          { id: "thought_level", options: [{ value: "high" }] }
        ]
      }
    });
  } else if (msg.method === "session/set_config_option") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        configOptions: [
          { id: "model", options: [{ value: "gemini-3.1-pro" }] },
          { id: "thought_level", options: [{ value: "high" }] }
        ]
      }
    });
  } else if (msg.method === "session/prompt") {
    if (stallMode) {
      return;
    }
    const text = msg.params.prompt[0].text;
    const denied = await askPermission("bash");
    if (denied.outcome.optionId !== "deny") {
      throw new Error("Expected bash tool to be denied");
    }
    const allowed = await askPermission("mcp_meowbert-bridge_meowbert_final_response");
    if (allowed.outcome.optionId !== "allow") {
      throw new Error("Expected meowbert_final_response to be allowed");
    }
    const reply = text.includes("Follow-up check") ? "Follow-up via same ACP session" : "Done via ACP";
    await callMcpTool("meowbert_final_response", { message: reply });
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        stopReason: "end_turn",
        usage: {
          inputTokens: 186,
          outputTokens: 28,
          cachedReadTokens: 60,
          cachedWriteTokens: 0,
          thoughtTokens: 10,
          totalTokens: 274
        }
      }
    });
  } else if (msg.method === "session/cancel") {
    // Wait for graceful shutdown or kill.
  } else if (msg.method === "session/close") {
    send({ jsonrpc: "2.0", id: msg.id, result: {} });
  }
});
`;

async function createTempProfile(): Promise<{ profile: HydratedAgyProfile; scriptPath: string; cleanupSync: ReturnType<typeof vi.fn> }> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-agy-test-"));
  const homeDir = path.join(rootDir, "home");
  const cwdDir = path.join(rootDir, "cwd");
  const mediaDir = path.join(rootDir, "media");
  await fs.mkdir(homeDir, { recursive: true });
  await fs.mkdir(cwdDir, { recursive: true });
  await fs.mkdir(mediaDir, { recursive: true });
  const scriptPath = path.join(rootDir, "fake-acp.cjs");
  await fs.writeFile(scriptPath, FAKE_ACP_SERVER_SCRIPT, "utf8");
  const cleanupSync = vi.fn(async () => {
    await fs.rm(rootDir, { recursive: true, force: true }).catch(() => undefined);
  });
  return {
    scriptPath,
    cleanupSync,
    profile: {
      credentialId: "cred-1",
      revision: 1,
      initialOauthTokenJson: "{}",
      rootDir,
      homeDir,
      cwdDir,
      mediaDir,
      logFilePath: path.join(rootDir, "acp.log"),
      tokenPath: path.join(homeDir, "token"),
      cleanupAndSync: cleanupSync
    }
  };
}

afterEach(async () => {
  await stopWorkerBridgeHost();
  delete process.env.FAKE_ACP_STALL;
  delete process.env.FAKE_ACP_REFUSE_RESUME;
});

describe("agy-acp protocol helpers", () => {
  it("maps agy usage counts without double-counting thought tokens", () => {
    expect(parseAgyUsageCounts({
      inputTokens: 186,
      outputTokens: 28,
      cachedReadTokens: 60,
      cachedWriteTokens: 4,
      thoughtTokens: 10,
      totalTokens: 278
    })).toEqual({
      inputTokens: 250,
      cachedInputTokens: 60,
      cacheWriteInputTokens: 4,
      outputTokens: 28,
      reasoningTokens: 10
    });
  });

  it("allows only allowlisted meowbert-bridge tools for the active session", () => {
    const allowedTools = new Set(["mcp_meowbert-bridge_meowbert_exec"]);
    const ok = decideAcpPermission({
      params: {
        sessionId: "s1",
        toolCall: { name: "mcp_meowbert-bridge_meowbert_exec" },
        options: [
          { optionId: "allow", kind: "allow_once" },
          { optionId: "deny", kind: "reject_once" }
        ]
      },
      activeSessionId: "s1",
      allowedToolNames: allowedTools,
      turnCancelled: false
    });
    expect(ok.allowed).toBe(true);
    expect(ok.response).toEqual({ outcome: { outcome: "selected", optionId: "allow" } });

    const denied = decideAcpPermission({
      params: {
        sessionId: "s1",
        toolCall: { name: "bash" },
        options: [
          { optionId: "allow", kind: "allow_once" },
          { optionId: "deny", kind: "reject_once" }
        ]
      },
      activeSessionId: "s1",
      allowedToolNames: allowedTools,
      turnCancelled: false
    });
    expect(denied.allowed).toBe(false);
    expect(denied.response).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });
  });

  it("toggles search_web, read_url_content, and read_url permissions while scoping read_file to mediaDir", () => {
    const offAgent = buildMcpOnlyAgentMarkdown({ webSearch: false });
    expect(offAgent).toContain("tools: [send_message, read_file]");
    expect(offAgent).not.toContain("search_web");

    const onAgent = buildMcpOnlyAgentMarkdown({ webSearch: true });
    expect(onAgent).toContain("tools: [send_message, read_file, search_web, read_url_content]");

    const offSettings = JSON.parse(buildIsolatedSettingsJson({
      mediaDir: "/tmp/run/media",
      brainDir: "/tmp/run/home/.gemini/antigravity-cli/brain",
      mcpConfigPath: "/tmp/run/home/.gemini/config/mcp_config.json",
      tokenPath: "/tmp/run/home/token",
      cacheDir: "/tmp/run/home/cache",
      webSearch: false
    })) as { agentMode: string; artifactReviewPolicy: string; permissions: { allow: string[]; deny: string[] } };
    expect(offSettings.agentMode).toBe("");
    expect(offSettings.artifactReviewPolicy).toBe("always-proceed");
    expect(offSettings.permissions.allow).toContain("read_file(/tmp/run/media)");
    expect(offSettings.permissions.allow).toContain("read_file(/tmp/run/home/.gemini/antigravity-cli/brain)");
    expect(offSettings.permissions.deny).toContain("read_url(*)");
    expect(offSettings.permissions.deny).toContain("read_file(/tmp/run/home/token)");
    expect(offSettings.permissions.deny).toContain("read_file(/tmp/run/home/.gemini/config/mcp_config.json)");
    expect(offSettings.permissions.deny).not.toContain("read_file(*)");

    const onSettings = JSON.parse(buildIsolatedSettingsJson({
      mediaDir: "/tmp/run/media",
      brainDir: "/tmp/run/home/.gemini/antigravity-cli/brain",
      tokenPath: "/tmp/run/home/token",
      cacheDir: "/tmp/run/home/cache",
      webSearch: true
    })) as { permissions: { allow: string[]; deny: string[] } };
    expect(onSettings.permissions.allow).toContain("read_url(*)");
    expect(onSettings.permissions.deny).not.toContain("read_url(*)");
  });

  it("detects when a session config option already has the requested value", () => {
    const options = [
      { id: "model", currentValue: "gemini-3.1-pro", options: [{ value: "gemini-3.1-pro" }] },
      { id: "thought_level", currentValue: "medium", options: [{ value: "medium" }, { value: "high" }] }
    ];
    expect(isConfigOptionCurrentValue(options, "model", "gemini-3.1-pro")).toBe(true);
    expect(isConfigOptionCurrentValue(options, "thought_level", "high")).toBe(false);
    expect(isConfigOptionCurrentValue(options, "missing", "x")).toBe(false);
  });
});

describe("AgyAcpDriver", () => {
  it("drives a full Bridge MCP round-trip, enforces permissions, and reports token usage", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const listRes = await fetch(bridgeHost.endpointUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${bridgeHost.bearerToken}`
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    });
    const listPayload = await listRes.json() as { result: { tools: Array<{ name: string; _meta?: Record<string, unknown> }> } };
    expect(listPayload.result.tools.length).toBeGreaterThan(0);
    for (const tool of listPayload.result.tools) {
      expect(tool._meta).toEqual({ "antigravity/alwaysLoad": true });
    }
    const { profile, scriptPath, cleanupSync } = await createTempProfile();
    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-1", taskId: "task-1", mode: "sandbox", session });
    const onUsage = vi.fn();

    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [scriptPath],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      agyModel: "gemini-3.1-pro",
      agyThinkingLevel: "high",
      onUsage
    });

    const driverDone = driver.start();
    const firstTurn = await session.handleModelTurn({
      instructions: "Test task",
      input: [{ role: "user", content: "Hello" }],
      tools: []
    });

    const fnCall = firstTurn.output[0] as { name: string; arguments: string; call_id: string };
    expect(fnCall.name).toBe("final_response");
    expect(JSON.parse(fnCall.arguments)).toMatchObject({ message: "Done via ACP" });

    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-1");
    await driverDone;

    expect(onUsage).toHaveBeenCalledWith({
      inputTokens: 246,
      cachedInputTokens: 60,
      cacheWriteInputTokens: 0,
      outputTokens: 28,
      reasoningTokens: 10
    });
    expect(cleanupSync).toHaveBeenCalledWith(expect.objectContaining({
      tierName: "Pro",
      tierId: "pro-tier",
      lastError: null
    }));
  });

  it("fails the bridge session when the ACP turn stalls past the inactivity timeout", async () => {
    process.env.FAKE_ACP_STALL = "1";
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile, scriptPath } = await createTempProfile();
    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-stall", taskId: "task-stall", mode: "sandbox", session });

    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [scriptPath],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      inactivityTimeoutMs: 150,
      hardTurnTimeoutMs: 1_000
    });

    const driverDone = driver.start();
    await expect(session.handleModelTurn({ instructions: "Stall test", input: [], tools: [] }))
      .rejects.toThrow(/stalled/i);

    await driver.stop();
    await driverDone;
    bridgeHost.registry.unregister("run-stall");
  });

  it("keeps the ACP session alive for a follow-up turn without re-running handshake", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile, scriptPath } = await createTempProfile();
    const firstSession = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-a", taskId: "task-reuse", mode: "sandbox", session: firstSession });

    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [scriptPath],
      profile,
      bridgeHost,
      bridgeSession: firstSession,
      sessionCode: handoff.sessionCode,
      keepAliveOnComplete: true
    });

    const firstDone = driver.start();
    const firstTurn = await firstSession.handleModelTurn({
      instructions: "Test task",
      input: [{ role: "user", content: "Hello" }],
      tools: []
    });
    expect(JSON.parse((firstTurn.output[0] as { arguments: string }).arguments)).toMatchObject({ message: "Done via ACP" });
    firstSession.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-a");
    await firstDone;
    expect(driver.isAlive()).toBe(true);

    const followUpSession = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    bridgeHost.registry.register({
      runId: "run-b",
      taskId: "task-reuse",
      mode: "sandbox",
      session: followUpSession,
      sessionCode: handoff.sessionCode
    });
    const secondDone = driver.runFollowUpTurn({ bridgeSession: followUpSession, previousInputLength: 1 });
    const secondTurn = await followUpSession.handleModelTurn({
      instructions: "Test task",
      input: [
        { role: "user", content: "Hello" },
        { role: "user", content: "Follow-up check" }
      ],
      tools: []
    });
    expect(JSON.parse((secondTurn.output[0] as { arguments: string }).arguments)).toMatchObject({
      message: "Follow-up via same ACP session"
    });
    followUpSession.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-b");
    await secondDone;
    await driver.stop();
  });

  it("ends a notes-only run cleanly when ACP ends its prompt without a tool call", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const notesScript = path.join(profile.rootDir, "fake-notes-acp.cjs");
    await fs.writeFile(notesScript, `
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      rl.on("line", (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_notes" } });
        else if (msg.method === "session/prompt") send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        else if (msg.method === "session/close") send({ jsonrpc: "2.0", id: msg.id, result: {} });
      });
    `, "utf8");
    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-notes", taskId: "task-notes", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [notesScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode
    });
    const driverDone = driver.start();
    const turn = await session.handleModelTurn({ input: [{ role: "user", content: "Save continuity notes" }], tools: [] });
    expect(turn.output).toEqual([]);
    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-notes");
    await driverDone;
  });

  it("hands a prompt that ends in chat text back to the run and prompts again with what the run says", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const chatScript = path.join(profile.rootDir, "fake-chat-acp.cjs");
    await fs.writeFile(chatScript, `
      ${LOAD_MCP_CONFIG_JS}
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      let prompts = 0;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      const update = (payload) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s_chat", update: payload } });
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
        const res = await fetch(mcpServer.serverUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        });
        return res.json();
      }
      rl.on("line", async (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") {
          mcpServer = loadBridgeMcpServer();
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_chat" } });
        } else if (msg.method === "session/prompt") {
          prompts += 1;
          if (prompts === 1) {
            update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Narration before a tool call." } });
            update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "read_file" });
            update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "The answer " } });
            update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "is 4." } });
          } else {
            await callMcp("meowbert_final_response", { response: msg.params.prompt[0].text });
          }
          send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        } else if (msg.method === "session/close") {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
    `, "utf8");

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-chat", taskId: "task-chat", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [chatScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode
    });

    const driverDone = driver.start();
    const input: unknown[] = [{ role: "user", content: "What is 2 + 2?" }];
    const firstTurn = await session.handleModelTurn({ input, tools: [] });
    const message = firstTurn.output[0] as { type: string; content: Array<{ text: string }> };
    expect(message.type).toBe("message");
    expect(message.content[0].text).toBe("The answer is 4.");

    const secondTurn = await session.handleModelTurn({
      input: [
        ...input,
        { role: "assistant", content: [{ type: "output_text", text: "The answer is 4." }] },
        { role: "user", content: "[System: Your reply was sent. Call final_response with an empty response.]" }
      ],
      tools: []
    });
    // The second prompt is the run's notice alone: the session's own text is not sent back to it.
    expect(JSON.parse((secondTurn.output[0] as { arguments: string }).arguments)).toEqual({
      response: "### USER\n[System: Your reply was sent. Call final_response with an empty response.]"
    });

    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-chat");
    await driverDone;
  });

  it("resets the consecutive plain-text turn limit after a prompt executes a Meowbert tool call", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const script = path.join(profile.rootDir, "fake-reset-plain-acp.cjs");
    await fs.writeFile(script, `
      ${LOAD_MCP_CONFIG_JS}
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      let prompts = 0;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      const update = (payload) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s_reset", update: payload } });
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
        await fetch(mcpServer.serverUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: prompts, method: "tools/call", params: { name, arguments: args } })
        });
      }
      rl.on("line", async (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") {
          mcpServer = loadBridgeMcpServer();
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_reset" } });
        } else if (msg.method === "session/prompt") {
          prompts += 1;
          if (prompts === 1) {
            update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "First update" } });
          } else if (prompts === 2) {
            await callMcp("meowbert_exec", { code: "return 1;" });
            update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "meowbert_exec" });
            update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Second update" } });
          } else {
            await callMcp("meowbert_final_response", { response: "All done" });
          }
          send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        } else if (msg.method === "session/close") {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
    `, "utf8");

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000, coalesceWindowMs: 0 });
    const handoff = bridgeHost.registry.register({ runId: "run-reset-plain", taskId: "task-reset-plain", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [script],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      maxPlainTextTurns: 1
    });

    const driverDone = driver.start();
    const input: unknown[] = [{ role: "user", content: "Do the work" }];
    const turn1 = await session.handleModelTurn({ input, tools: [] });
    expect((turn1.output[0] as { type: string }).type).toBe("message");

    input.push({ role: "assistant", content: [{ type: "output_text", text: "First update" }] }, { role: "user", content: "Continue" });
    const turn2 = await session.handleModelTurn({ input, tools: [] });
    const execCall = turn2.output[0] as { call_id: string; name: string };
    expect(execCall.name).toBe("exec");

    input.push(execCall, { type: "function_call_output", call_id: execCall.call_id, output: "1" });
    const turn3 = await session.handleModelTurn({ input, tools: [] });
    expect((turn3.output[0] as { type: string }).type).toBe("message");

    input.push({ role: "assistant", content: [{ type: "output_text", text: "Second update" }] }, { role: "user", content: "Finish" });
    const turn4 = await session.handleModelTurn({ input, tools: [] });
    expect((turn4.output[0] as { name: string }).name).toBe("final_response");

    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-reset-plain");
    await driverDone;
  });

  it("reopens a kept session with session/resume, and starts a new one when agy refuses", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const sessionId = "sess-resume-0001";
    const resumeScript = `
      ${LOAD_MCP_CONFIG_JS}
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      let systemPromptAppend = null;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
        await fetch(mcpServer.serverUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        });
      }
      rl.on("line", async (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/resume") {
          if (process.env.FAKE_ACP_REFUSE_RESUME === "1") {
            send({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "unknown session" } });
            return;
          }
          mcpServer = loadBridgeMcpServer();
          systemPromptAppend = msg.params._meta?.antigravity?.systemPrompt?.append ?? null;
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: msg.params.sessionId } });
        } else if (msg.method === "session/new") {
          mcpServer = loadBridgeMcpServer();
          systemPromptAppend = msg.params._meta?.antigravity?.systemPrompt?.append ?? null;
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "${sessionId}" } });
        } else if (msg.method === "session/prompt") {
          await callMcp("meowbert_final_response", { response: JSON.stringify({ text: msg.params.prompt[0].text, systemPromptAppend }) });
          send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        } else if (msg.method === "session/close") {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
    `;
    const firstBody = { instructions: "Test task", input: [{ role: "user", content: "Hello" }], tools: [] };
    const resultOf = (turn: { output: unknown[] }) =>
      JSON.parse((JSON.parse((turn.output[0] as { arguments: string }).arguments) as { response: string }).response) as {
        text: string;
        systemPromptAppend: string | null;
      };

    // First process: one run, then the session is closed and kept.
    const first = await createTempProfile();
    const firstScript = path.join(first.profile.rootDir, "fake-resume-acp.cjs");
    await fs.writeFile(firstScript, resumeScript, "utf8");
    const firstSession = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const firstHandoff = bridgeHost.registry.register({ runId: "run-keep", taskId: "task-keep", mode: "sandbox", session: firstSession });
    const firstDriver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [firstScript],
      profile: first.profile,
      bridgeHost,
      bridgeSession: firstSession,
      sessionCode: firstHandoff.sessionCode,
      systemPromptAppend: firstBody.instructions,
      keepAliveOnComplete: true
    });
    const firstDone = firstDriver.start();
    const firstTurn = await firstSession.handleModelTurn(firstBody);
    const firstResult = resultOf(firstTurn);
    expect(firstResult.systemPromptAppend).toBe("Test task");
    expect(firstResult.text).not.toContain("### SYSTEM INSTRUCTIONS");
    expect(firstResult.text).toContain("Hello");
    const ownedTail = firstSession.getOwnedTail();
    firstSession.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-keep");
    await firstDone;

    const conversationPath = path.join(first.profile.homeDir, ".gemini", "antigravity-cli", "conversations", `${sessionId}.db`);
    await fs.mkdir(path.dirname(conversationPath), { recursive: true });
    await fs.writeFile(conversationPath, "conversation-bytes");
    const closed = await firstDriver.stopForResume();
    expect(closed).toMatchObject({ acpSessionId: sessionId, profileRootDir: first.profile.rootDir });

    const followUpBody = {
      ...firstBody,
      input: [
        ...firstBody.input,
        firstTurn.output[0],
        { type: "function_call_output", call_id: (firstTurn.output[0] as { call_id: string }).call_id, output: "{\"ok\":true}" },
        { role: "user", content: "Follow-up question" }
      ]
    };
    let lastCleanupSync: ReturnType<typeof vi.fn> | null = null;
    const reopen = async (runId: string, required = false) => {
      const next = await createTempProfile();
      lastCleanupSync = next.cleanupSync;
      const script = path.join(next.profile.rootDir, "fake-resume-acp.cjs");
      await fs.writeFile(script, resumeScript, "utf8");
      expect(await restoreAgyConversation(next.profile.homeDir, sessionId, closed!.conversationArchive)).toBe(true);
      const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
      const handoff = bridgeHost.registry.register({ runId, taskId: "task-keep", mode: "sandbox", session });
      const driver = new AgyAcpDriver({
        command: process.execPath,
        extraArgs: [script],
        profile: next.profile,
        bridgeHost,
        bridgeSession: session,
        sessionCode: handoff.sessionCode,
        systemPromptAppend: followUpBody.instructions,
        resume: { acpSessionId: sessionId, previousInputLength: 1, ownedTail, required }
      });
      const done = driver.start();
      try {
        return resultOf(await session.handleModelTurn(followUpBody));
      } finally {
        session.onRunEnded({ status: "completed" });
        bridgeHost.registry.unregister(runId);
        await done;
      }
    };

    // Reopened: the session already holds the earlier conversation, so only the new part is sent,
    // while _meta.antigravity.systemPrompt.append restores the session system prompt overlay.
    const resumed = await reopen("run-resume");
    expect(resumed.systemPromptAppend).toBe("Test task");
    expect(resumed.text).toContain("Follow-up question");
    expect(resumed.text).not.toContain("### SYSTEM INSTRUCTIONS");
    expect(resumed.text).not.toContain("[Prior tool call");

    // Refused: a new session gets the whole conversation, with instructions still in systemPrompt.append.
    process.env.FAKE_ACP_REFUSE_RESUME = "1";
    try {
      const fresh = await reopen("run-refused");
      expect(fresh.systemPromptAppend).toBe("Test task");
      expect(fresh.text).not.toContain("### SYSTEM INSTRUCTIONS");
      expect(fresh.text).toContain("Hello");
      expect(fresh.text).toContain("Follow-up question");

      // Refused when the reopen is required: the session fails without marking the credential broken.
      await expect(reopen("run-refused-required", true)).rejects.toThrow(/could not reopen the kept session/);
      expect(lastCleanupSync).toHaveBeenCalledWith(expect.objectContaining({ lastError: null }));
    } finally {
      delete process.env.FAKE_ACP_REFUSE_RESUME;
    }
  });

  it("resets hardTurnTimer across active bridge MCP tool calls so long multi-step turns are not killed", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const multiStepScript = path.join(profile.rootDir, "fake-multistep-acp.cjs");
    await fs.writeFile(multiStepScript, `
      ${LOAD_MCP_CONFIG_JS}
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
        const res = await fetch(mcpServer.serverUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: Math.floor(Math.random() * 100000), method: "tools/call", params: { name, arguments: args } })
        });
        return res.json();
      }
      rl.on("line", async (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") {
          mcpServer = loadBridgeMcpServer();
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_multi" } });
        } else if (msg.method === "session/prompt") {
          await wait(120);
          await callMcp("meowbert_exec", { code: "step1" });
          await wait(120);
          await callMcp("meowbert_exec", { code: "step2" });
          await wait(120);
          await callMcp("meowbert_final_response", { response: "Completed all steps" });
          send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        } else if (msg.method === "session/close") {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
    `, "utf8");

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000, coalesceWindowMs: 0 });
    const handoff = bridgeHost.registry.register({ runId: "run-multi", taskId: "task-multi", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [multiStepScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      inactivityTimeoutMs: 2_000,
      hardTurnTimeoutMs: 260
    });

    const driverDone = driver.start();
    const turn1 = await session.handleModelTurn({ input: [{ role: "user", content: "Do multi-step work" }], tools: [] });
    const fc1 = turn1.output[0] as { call_id: string; name: string };
    expect(fc1.name).toBe("exec");

    const turn2 = await session.handleModelTurn({
      input: [
        { role: "user", content: "Do multi-step work" },
        fc1,
        { type: "function_call_output", call_id: fc1.call_id, output: "ok1" }
      ],
      tools: []
    });
    const fc2 = turn2.output[0] as { call_id: string; name: string };
    expect(fc2.name).toBe("exec");

    const turn3 = await session.handleModelTurn({
      input: [
        { role: "user", content: "Do multi-step work" },
        fc1,
        { type: "function_call_output", call_id: fc1.call_id, output: "ok1" },
        fc2,
        { type: "function_call_output", call_id: fc2.call_id, output: "ok2" }
      ],
      tools: []
    });
    expect((turn3.output[0] as { name: string }).name).toBe("final_response");

    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-multi");
    await driverDone;
  });

  it("cleans up the ACP subprocess when prompts keep ending without a completion tool, even with keepAliveOnComplete", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile, cleanupSync } = await createTempProfile();
    const noToolScript = path.join(profile.rootDir, "fake-notool-acp.cjs");
    await fs.writeFile(noToolScript, `
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      rl.on("line", (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_notool" } });
        else if (msg.method === "session/prompt") send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        else if (msg.method === "session/close") send({ jsonrpc: "2.0", id: msg.id, result: {} });
      });
    `, "utf8");

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-notool", taskId: "task-notool", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [noToolScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      keepAliveOnComplete: true,
      maxPlainTextTurns: 0
    });

    const driverDone = driver.start();
    await expect(session.handleModelTurn({ input: [{ role: "user", content: "Hello" }], tools: [] }))
      .rejects.toThrow(/without finishing the Meowbert run/i);

    await driverDone;
    bridgeHost.registry.unregister("run-notool");
    expect(driver.isAlive()).toBe(false);
    expect(cleanupSync).toHaveBeenCalledWith(expect.objectContaining({
      lastError: expect.stringMatching(/without finishing the Meowbert run/i)
    }));
  });

  it("budgets oversized cold-start prompts under maxPromptBytes and stages full context to mediaDir", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const inspectScript = path.join(profile.rootDir, "fake-budget-acp.cjs");
    await fs.writeFile(inspectScript, `
      ${LOAD_MCP_CONFIG_JS}
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(mcpServer.headers || {}) };
        const res = await fetch(mcpServer.serverUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
        });
        return res.json();
      }
      rl.on("line", async (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") {
          mcpServer = loadBridgeMcpServer();
          send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_budget" } });
        } else if (msg.method === "session/prompt") {
          const text = msg.params.prompt[0].text;
          await callMcp("meowbert_final_response", {
            response: JSON.stringify({
              bytes: Buffer.byteLength(text, "utf8"),
              hasLatest: text.includes("LATEST_FIX_REQUEST"),
              hasStagedPointer: text.includes("prompt-context-001.md")
            })
          });
          send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        } else if (msg.method === "session/close") {
          send({ jsonrpc: "2.0", id: msg.id, result: {} });
        }
      });
    `, "utf8");

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-budget", taskId: "task-budget", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [inspectScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      maxPromptBytes: 12_000
    });

    const driverDone = driver.start();
    const turn = await session.handleModelTurn({
      instructions: "Follow rules.",
      input: [
        { role: "user", content: "Turn 1 question" },
        { type: "function_call", call_id: "c1", name: "exec", arguments: "{}" },
        { type: "function_call_output", call_id: "c1", output: "HUGE_DUMP_" + "z".repeat(40_000) },
        { role: "assistant", content: "Turn 1 answer" },
        { role: "user", content: "LATEST_FIX_REQUEST" }
      ],
      tools: []
    });
    const payload = JSON.parse(JSON.parse((turn.output[0] as { arguments: string }).arguments).response) as {
      bytes: number;
      hasLatest: boolean;
      hasStagedPointer: boolean;
    };
    expect(payload.bytes).toBeLessThanOrEqual(12_000);
    expect(payload.hasLatest).toBe(true);
    expect(payload.hasStagedPointer).toBe(true);

    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-budget");
    await driverDone;
  });

  it("awaits in-flight failure cleanup when stop() is called concurrently", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const noToolScript = path.join(profile.rootDir, "fake-concurrent-cleanup.cjs");
    await fs.writeFile(noToolScript, `
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      rl.on("line", (line) => {
        const msg = JSON.parse(line);
        if (msg.method === "initialize") send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
        else if (msg.method === "session/new") send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s_cleanup" } });
        else if (msg.method === "session/prompt") send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
        else if (msg.method === "session/close") send({ jsonrpc: "2.0", id: msg.id, result: {} });
      });
    `, "utf8");

    let releaseCleanup!: () => void;
    let cleanupStarted!: () => void;
    const cleanupStartedPromise = new Promise<void>((resolve) => { cleanupStarted = resolve; });
    let cleanupFinished = false;
    profile.cleanupAndSync = vi.fn(async () => {
      cleanupStarted();
      await new Promise<void>((resolve) => { releaseCleanup = resolve; });
      cleanupFinished = true;
      await fs.rm(profile.rootDir, { recursive: true, force: true }).catch(() => undefined);
    });

    const session = new BridgeSession({ connectTimeoutMs: 10_000, idleTimeoutMs: 10_000 });
    const handoff = bridgeHost.registry.register({ runId: "run-cleanup", taskId: "task-cleanup", mode: "sandbox", session });
    const driver = new AgyAcpDriver({
      command: process.execPath,
      extraArgs: [noToolScript],
      profile,
      bridgeHost,
      bridgeSession: session,
      sessionCode: handoff.sessionCode,
      keepAliveOnComplete: true,
      maxPlainTextTurns: 0
    });

    const driverDone = driver.start();
    await expect(session.handleModelTurn({ input: [{ role: "user", content: "Hello" }], tools: [] }))
      .rejects.toThrow(/without finishing the Meowbert run/i);
    await cleanupStartedPromise;

    let stopResolved = false;
    const stopPromise = driver.stop().then(() => { stopResolved = true; });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(stopResolved).toBe(false);
    expect(cleanupFinished).toBe(false);

    releaseCleanup();
    await Promise.all([stopPromise, driverDone]);
    expect(stopResolved).toBe(true);
    expect(cleanupFinished).toBe(true);
    bridgeHost.registry.unregister("run-cleanup");
  });
});
