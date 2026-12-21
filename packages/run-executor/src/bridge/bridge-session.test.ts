import { describe, expect, it, vi } from "vitest";
import { BridgeSession, BridgeSessionError } from "./bridge-session.js";
import { createBridgeModelGateway } from "./bridge-model-gateway.js";
import { runBridgeWebSearch } from "./bridge-web-search.js";
import type { ModelGateway } from "../agent/ports/model-gateway.js";

const SAMPLE_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+pW5QAAAAASUVORK5CYII=";

describe("BridgeSession and BridgeModelGateway", () => {
  it("inverts turns, forwards shownItems images and mid-run steering, and resolves final_response on run end", async () => {
    const statuses: string[] = [];
    const session = new BridgeSession({
      coalesceWindowMs: 0,
      onStatusChange: (status) => statuses.push(status)
    });
    const gateway = createBridgeModelGateway({ session });

    const req1Body = {
      instructions: "Follow workspace rules.",
      input: [{ role: "user", content: [{ type: "input_text", text: "Inspect chart.png" }] }],
      tools: [
        { type: "function", name: "view_image", description: "View image", parameters: { type: "object", properties: { file_path: { type: "string" } }, required: ["file_path"] } },
        { type: "custom", name: "apply_patch", description: "Patch file" },
        { type: "function", name: "final_response", description: "Finish", parameters: { type: "object", properties: { response: { type: "string" } }, required: ["response"] } }
      ]
    };

    // Start turn 1 before harness connects
    const turn1Promise = gateway.create({ purpose: "turn", body: req1Body, timeoutMs: 60_000 });

    // Harness claims session
    const startResult = await session.claimStart();
    expect(startResult.isError).toBeUndefined();
    expect(startResult.content[0]).toMatchObject({ type: "text" });
    expect((startResult.content[0] as { type: "text"; text: string }).text).toContain("Inspect chart.png");
    expect(statuses).toEqual(["connected"]);

    // Tool normalization turns custom apply_patch into a function tool
    const tools = session.listAvailableTools();
    expect(tools.map((t) => t.name)).toEqual(["view_image", "apply_patch", "final_response"]);

    // Harness calls view_image
    const imageCallPromise = session.invokeTool("view_image", { file_path: "chart.png" });
    const turn1 = await turn1Promise;
    expect(turn1.weightedTokens).toBeNull();
    expect(turn1.response.output).toHaveLength(1);
    const fc1 = turn1.response.output[0] as { type: string; call_id: string; name: string; arguments: string };
    expect(fc1.type).toBe("function_call");
    expect(fc1.name).toBe("view_image");

    // Loop executes view_image and calls gateway.create(req #2) with output + shownItems image + steering
    const req2Body = {
      ...req1Body,
      input: [
        ...req1Body.input,
        fc1,
        { type: "function_call_output", call_id: fc1.call_id, output: JSON.stringify({ ok: true, file_path: "/task/chart.png" }) },
        { role: "user", content: [{ type: "input_image", image_url: `data:image/png;base64,${SAMPLE_PNG_BASE64}` }] },
        { role: "user", content: [{ type: "input_text", text: "Also mention the peak value." }] }
      ]
    };
    const turn2Promise = gateway.create({ purpose: "turn", body: req2Body, timeoutMs: 60_000 });

    const imageResult = await imageCallPromise;
    expect(imageResult.content.some((block) => block.type === "image" && block.mimeType === "image/png" && block.data === SAMPLE_PNG_BASE64)).toBe(true);
    expect(imageResult.content.some((block) => block.type === "text" && block.text.includes("Also mention the peak value."))).toBe(true);

    // Harness calls final_response — loop will exit without req #3
    const finalCallPromise = session.invokeTool("final_response", { response: "Peak is 42.", notify: true });
    const turn2 = await turn2Promise;
    const fc2 = turn2.response.output[0] as { name: string };
    expect(fc2.name).toBe("final_response");

    // Run finalizes and resolves the waiting final_response MCP call cleanly
    session.onRunEnded({ status: "completed" });
    const finalResult = await finalCallPromise;
    expect(finalResult.isError).toBe(false);
    expect((finalResult.content[0] as { type: "text"; text: string }).text).toContain("finalized");
    expect(statuses).toEqual(["connected", "completed"]);
  });

  it("handles claimStart arriving slightly before turn 1 and coalesces parallel tool calls", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 20 });
    const startPromise = session.claimStart();

    const turn1Promise = session.handleModelTurn({
      input: [{ role: "user", content: "Hello" }],
      tools: []
    });

    const started = await startPromise;
    expect(started.isError).toBeUndefined();

    const callA = session.invokeTool("run_shell", { command: "echo A" });
    const callB = session.invokeTool("run_shell", { command: "echo B" });
    const resp = await turn1Promise;
    expect(resp.output).toHaveLength(2);
    const [fcA, fcB] = resp.output as Array<{ call_id: string; name: string }>;

    const turn2Promise = session.handleModelTurn({
      input: [
        { role: "user", content: "Hello" },
        fcA,
        { type: "function_call_output", call_id: fcA.call_id, output: "A" },
        fcB,
        { type: "function_call_output", call_id: fcB.call_id, output: "B" }
      ],
      tools: []
    });

    const [resA, resB] = await Promise.all([callA, callB]);
    expect((resA.content[0] as { type: "text"; text: string }).text).toBe("A");
    expect((resB.content[0] as { type: "text"; text: string }).text).toBe("B");

    session.cancel();
    await expect(turn2Promise).rejects.toThrow("TASK_CANCELLED");
  });

  it("parks cleanly on idle timeout and rejects tools called before start or after cancel", async () => {
    const session = new BridgeSession({ connectTimeoutMs: 40, idleTimeoutMs: 40, coalesceWindowMs: 0 });
    const earlyCall = await session.invokeTool("run_shell", { command: "ls" });
    expect(earlyCall.isError).toBe(true);
    expect((earlyCall.content[0] as { type: "text"; text: string }).text).toContain("meowbert_start");

    const turnPromise = session.handleModelTurn({ input: [], tools: [] });
    await expect(turnPromise).rejects.toBeInstanceOf(BridgeSessionError);
    expect(session.getStatus()).toBe("parked");

    const postParkCall = await session.invokeTool("run_shell", { command: "ls" });
    expect(postParkCall.isError).toBe(true);
  });

  it("delegates auxiliary calls to fallback gateway and disables compaction and quota checks", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const fallback: ModelGateway = {
      create: vi.fn(async () => ({ response: { id: "title_1", output: [], output_text: "" } as never, weightedTokens: 5 })),
      isQuotaExceeded: vi.fn(async () => true)
    };
    const gateway = createBridgeModelGateway({ session, fallback });

    expect(await gateway.isQuotaExceeded()).toBe(false);
    const titleRes = await gateway.create({ purpose: "title", body: {}, timeoutMs: 5_000 });
    expect(titleRes.weightedTokens).toBe(5);
    expect(fallback.create).toHaveBeenCalledOnce();

    await expect(gateway.create({ purpose: "compaction", body: {}, timeoutMs: 5_000 })).rejects.toThrow(/compaction/i);
  });

  it("runs bridge web search via hosted web_search tool for non-Claude models and cherry header for Claude", async () => {
    const create = vi.fn(async () => ({
      response: { id: "ws_1", output: [], output_text: "Result with https://example.com" } as never,
      weightedTokens: 3
    }));
    const models: ModelGateway = { create, isQuotaExceeded: async () => false };

    const openaiAnswer = await runBridgeWebSearch({
      models,
      chatGptCodex: false,
      modelType: "openai",
      query: "latest node lts"
    });
    expect(openaiAnswer).toContain("https://example.com");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      purpose: "web_search",
      body: expect.objectContaining({
        tools: [expect.objectContaining({ type: "web_search" })]
      })
    }));

    create.mockClear();
    const claudeAnswer = await runBridgeWebSearch({
      models,
      chatGptCodex: false,
      modelType: "claude",
      query: "latest node lts"
    });
    expect(claudeAnswer).toContain("https://example.com");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      purpose: "web_search",
      headers: expect.objectContaining({ "x-meridian-agent": "cherry" }),
      body: expect.objectContaining({ tools: [] })
    }));
  });

  it("extracts arbitrary base64 input_file MIME types, parameterized image data URLs, and input_audio blocks", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const audioBase64 = Buffer.from("ID3fake-mp3").toString("base64");
    const videoBase64 = Buffer.from("ftypmp42").toString("base64");
    const turnPromise = session.handleModelTurn({
      input: [{
        role: "user",
        content: [
          { type: "input_text", text: "Check all attachments" },
          { type: "input_image", image_url: `data:IMAGE/PNG;charset=utf-8;base64,${SAMPLE_PNG_BASE64}` },
          { type: "input_file", file_data: `data:video/mp4;base64,${videoBase64}`, filename: "clip.mp4" },
          { type: "input_audio", input_audio: { data: audioBase64, format: "mp3" } }
        ]
      }],
      tools: []
    });

    const started = await session.claimStart();
    expect(started.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "image", mimeType: "image/png", data: SAMPLE_PNG_BASE64 }),
      expect.objectContaining({
        type: "resource",
        resource: expect.objectContaining({ mimeType: "video/mp4", blob: videoBase64 })
      }),
      expect.objectContaining({
        type: "resource",
        resource: expect.objectContaining({ mimeType: "audio/mpeg", blob: audioBase64 })
      })
    ]));

    session.cancel();
    await expect(turnPromise).rejects.toThrow("TASK_CANCELLED");
  });

  it("preserves RUN_TIME_LIMIT_REACHED on abort", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const controller = new AbortController();
    const abortedTurn = session.handleModelTurn({ input: [], tools: [] }, controller.signal);
    controller.abort(new Error("RUN_TIME_LIMIT_REACHED"));
    await expect(abortedTurn).rejects.toThrow("RUN_TIME_LIMIT_REACHED");
  });

  it("hands a plain-text turn back to the run and returns what the run says next", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const input: unknown[] = [{ role: "user", content: "What is 2 + 2?" }];
    const firstTurn = session.handleModelTurn({ input, tools: [] });
    await session.claimStart();

    const next = session.handBackTurn("It is 4.");
    const response = await firstTurn;
    expect(response.output).toEqual([expect.objectContaining({
      type: "message",
      content: [expect.objectContaining({ type: "output_text", text: "It is 4." })]
    })]);
    expect(session.getOwnedTail()).toEqual({ callIds: [], hasText: true });

    // The run records the text and its own notice, then asks for another turn.
    const secondTurn = session.handleModelTurn({
      input: [
        ...input,
        { role: "assistant", content: [{ type: "output_text", text: "It is 4." }] },
        { role: "user", content: "[System: Your plain-text reply was sent to the user.]" }
      ],
      tools: []
    });
    const parts = await next;
    expect(parts?.items.map((item) => item.text)).toEqual(["### USER\n[System: Your plain-text reply was sent to the user.]"]);

    session.cancel();
    await expect(secondTurn).rejects.toThrow("TASK_CANCELLED");
  });

  it("resolves a handed-back turn with null when the run ends there", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0, promptOptions: { completionMode: "notes_only" } });
    const turn = session.handleModelTurn({ input: [{ role: "user", content: "Save notes" }], tools: [] });
    const started = await session.claimStart();
    expect((started.content[0] as { type: "text"; text: string }).text).toContain("notes-only");

    const next = session.handBackTurn("");
    expect((await turn).output).toEqual([]);
    session.onRunEnded({ status: "completed" });
    await expect(next).resolves.toBeNull();
  });

  it("gives a session that already holds the conversation only what is new, without its own last call", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const earlier = [{ role: "user", content: "Summarize the report" }];
    const turn = session.handleModelTurn({
      instructions: "Follow workspace rules.",
      input: [
        ...earlier,
        { type: "function_call", call_id: "own_1", name: "final_response", arguments: "{\"response\":\"A long answer\"}" },
        { type: "function_call_output", call_id: "own_1", output: "{\"ok\":true}" },
        { type: "function_call", call_id: "other_1", name: "exec", arguments: "{\"code\":\"1\"}" },
        { type: "function_call_output", call_id: "other_1", output: "1" },
        { role: "user", content: "Now shorten it" }
      ],
      tools: []
    });

    const claim = await session.claimPrompt({
      previousInputLength: earlier.length,
      ownedTail: { callIds: ["own_1"], hasText: false }
    });
    expect(claim.ok && claim.parts.items.map((item) => item.text)).toEqual([
      "[Output of your final_response call]\n{\"ok\":true}",
      "[Prior tool call #2: exec] {\"code\":\"1\"}",
      "[Prior tool output #2]\n1",
      "### USER\nNow shorten it"
    ]);
    expect(claim.ok && claim.parts.instructions).toBeNull();

    // With nothing new, the session is told to continue; it is never sent the whole request again.
    const nothingNew = await session.claimPrompt({ previousInputLength: 6 });
    expect(nothingNew.ok && nothingNew.parts.items).toEqual([]);

    session.cancel();
    await expect(turn).rejects.toThrow("TASK_CANCELLED");
  });

  it("does not drop a later unrelated assistant message when ownedTail.hasText was not persisted at the slice start", async () => {
    const session = new BridgeSession({ coalesceWindowMs: 0 });
    const turn = session.handleModelTurn({
      input: [
        { role: "user", content: "First" },
        { role: "user", content: "Second" },
        { role: "assistant", content: "Reply from another model" }
      ],
      tools: []
    });

    const claim = await session.claimPrompt({
      previousInputLength: 1,
      ownedTail: { callIds: [], hasText: true }
    });
    expect(claim.ok && claim.parts.items.map((item) => item.text)).toEqual([
      "### USER\nSecond",
      "### ASSISTANT\nReply from another model"
    ]);

    session.cancel();
    await expect(turn).rejects.toThrow("TASK_CANCELLED");
  });

  it("opens the initial prompt with the system instructions, ahead of the mode-specific header", async () => {
    const session = new BridgeSession({
      coalesceWindowMs: 0,
      promptOptions: { completionMode: "swarm_lane", directToolNames: ["exec"] }
    });
    const turn = session.handleModelTurn({
      instructions: "Follow workspace rules.",
      input: [{ role: "user", content: "Go" }],
      tools: [
        { type: "function", name: "exec", parameters: { type: "object", properties: {} } },
        { type: "function", name: "submit", parameters: { type: "object", properties: {} } }
      ]
    });
    const text = ((await session.claimStart()).content[0] as { type: "text"; text: string }).text;
    expect(text.startsWith("### SYSTEM INSTRUCTIONS\nFollow workspace rules.")).toBe(true);
    expect(text.indexOf("[Meowbert Bridge")).toBeGreaterThan(text.indexOf("Follow workspace rules."));
    // Tools the harness has as MCP tools of their own are not listed again.
    expect(text).toContain("### AVAILABLE MEOWBERT TOOLS\nsubmit\n");

    session.cancel();
    await expect(turn).rejects.toThrow("TASK_CANCELLED");
  });

  it("preserves custom_tool_call and apply_patch_call items and outputs in initial prompts", async () => {
    const session = new BridgeSession({
      coalesceWindowMs: 0,
      promptOptions: { allowStagedMediaRead: true, allowNativeFileViewing: false, completionMode: "workflow_review" }
    });
    const turn = session.handleModelTurn({
      input: [
        { type: "custom_tool_call", call_id: "c1", name: "apply_patch", input: "*** Begin Patch" },
        { type: "custom_tool_call_output", call_id: "c1", output: "Patched ok" },
        { type: "apply_patch_call", call_id: "c2", operation: { type: "update_file", path: "a.ts" } },
        { type: "apply_patch_call_output", call_id: "c2", output: "Updated a.ts" }
      ],
      tools: []
    });
    const started = await session.claimStart();
    const text = (started.content[0] as { type: "text"; text: string }).text;
    expect(text).toContain("[Prior tool call #1: apply_patch] *** Begin Patch");
    expect(text).toContain("[Prior tool output #1]\nPatched ok");
    expect(text).toContain("[Prior tool call #2: apply_patch]");
    expect(text).toContain("[Prior tool output #2]\nUpdated a.ts");
    expect(text).toContain("`submit_review`");
    expect(text).not.toContain("`view_file_native`");
    session.cancel();
    await expect(turn).rejects.toThrow("TASK_CANCELLED");
  });
});
