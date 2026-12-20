import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgeSession } from "@meowbert/run-executor/bridge/index";
import { AgyAcpDriver } from "./agy-acp-driver.js";
import { ensureWorkerBridgeHost, stopWorkerBridgeHost } from "./agy-bridge-host.js";
import {
  buildAgyContinuationNudgePrompt,
  decideAcpPermission,
  isConfigOptionCurrentValue,
  parseAgyUsageCounts
} from "./agy-acp-protocol.js";
import {
  buildIsolatedSettingsJson,
  buildMcpOnlyAgentMarkdown,
  type HydratedAgyProfile
} from "./agy-profile-dir.js";

const FAKE_ACP_SERVER_SCRIPT = `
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
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  for (const h of mcpServer.headers || []) headers[h.name] = h.value;
  const res = await fetch(mcpServer.url, {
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
    mcpServer = msg.params.mcpServers[0];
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
      tokenPath: "/tmp/run/home/token",
      cacheDir: "/tmp/run/home/cache",
      webSearch: false
    })) as { permissions: { allow: string[]; deny: string[] } };
    expect(offSettings.permissions.allow).toContain("read_file(/tmp/run/media)");
    expect(offSettings.permissions.deny).toContain("read_url(*)");
    expect(offSettings.permissions.deny).toContain("read_file(/tmp/run/home/token)");
    expect(offSettings.permissions.deny).not.toContain("read_file(*)");

    const onSettings = JSON.parse(buildIsolatedSettingsJson({
      mediaDir: "/tmp/run/media",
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

  it("directs each completion mode to its expected terminal tool in continuation nudges", () => {
    expect(buildAgyContinuationNudgePrompt({ completionMode: "swarm_lane" })).toContain("`submit`");
    expect(buildAgyContinuationNudgePrompt({ completionMode: "workflow_response" })).toContain("`submit_response`");
    expect(buildAgyContinuationNudgePrompt({ completionMode: "workflow_review" })).toContain("`submit_review`");
    expect(buildAgyContinuationNudgePrompt({ completionMode: "default" })).toContain("`meowbert_final_response`");
  });
});

describe("AgyAcpDriver", () => {
  it("drives a full Bridge MCP round-trip, enforces permissions, and reports token usage", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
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

  it("finishes a notes_only turn cleanly without nudging when ACP ends without a tool call", async () => {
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
      sessionCode: handoff.sessionCode,
      completionMode: "notes_only"
    });
    const driverDone = driver.start();
    const turn = await session.handleModelTurn({ input: [{ role: "user", content: "Save continuity notes" }], tools: [] });
    expect(turn.output).toEqual([]);
    session.onRunEnded({ status: "completed" });
    bridgeHost.registry.unregister("run-notes");
    await driverDone;
  });

  it("resets hardTurnTimer across active bridge MCP tool calls so long multi-step turns are not killed", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const multiStepScript = path.join(profile.rootDir, "fake-multistep-acp.cjs");
    await fs.writeFile(multiStepScript, `
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
        for (const h of mcpServer.headers || []) headers[h.name] = h.value;
        const res = await fetch(mcpServer.url, {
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
          mcpServer = msg.params.mcpServers[0];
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

  it("cleans up the ACP subprocess when a turn fails after exhausting nudges even with keepAliveOnComplete", async () => {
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
      maxEndTurnNudges: 0
    });

    const driverDone = driver.start();
    await expect(session.handleModelTurn({ input: [{ role: "user", content: "Hello" }], tools: [] }))
      .rejects.toThrow(/without calling meowbert_final_response/i);

    await driverDone;
    bridgeHost.registry.unregister("run-notool");
    expect(driver.isAlive()).toBe(false);
    expect(cleanupSync).toHaveBeenCalledWith(expect.objectContaining({
      lastError: expect.stringMatching(/without calling meowbert_final_response/i)
    }));
  });

  it("budgets oversized cold-start prompts under maxPromptBytes and stages full context to mediaDir", async () => {
    const bridgeHost = await ensureWorkerBridgeHost();
    const { profile } = await createTempProfile();
    const inspectScript = path.join(profile.rootDir, "fake-budget-acp.cjs");
    await fs.writeFile(inspectScript, `
      const readline = require("node:readline");
      const rl = readline.createInterface({ input: process.stdin });
      let mcpServer = null;
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
      async function callMcp(name, args) {
        const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
        for (const h of mcpServer.headers || []) headers[h.name] = h.value;
        const res = await fetch(mcpServer.url, {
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
          mcpServer = msg.params.mcpServers[0];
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
      maxEndTurnNudges: 0
    });

    const driverDone = driver.start();
    await expect(session.handleModelTurn({ input: [{ role: "user", content: "Hello" }], tools: [] }))
      .rejects.toThrow(/without calling meowbert_final_response/i);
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
