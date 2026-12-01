import { describe, expect, it, vi } from "vitest";
import { MAX_PARALLEL_TOOL_CALLS, runCodeModeScript } from "./script-runtime.js";

function echoTools() {
  const calls: Array<{ name: string; args: unknown }> = [];
  const callTool = vi.fn(async (name: string, args: unknown) => {
    calls.push({ name, args });
    if (name === "fail") throw new Error("tool exploded");
    return { name, args };
  });
  return { calls, callTool };
}

describe("runCodeModeScript", () => {
  it("chains dependent tool calls and returns only what the script logs and returns", async () => {
    const { calls, callTool } = echoTools();
    const result = await runCodeModeScript({
      code: `
        const first = await tools.read({ path: "a.txt" });
        const second = await tools.read({ path: first.args.path + ".bak" });
        console.log("checked", second.args.path, { ok: true });
        return { paths: [first.args.path, second.args.path] };
      `,
      toolNames: ["read"],
      env: {},
      callTool,
      timeoutMs: 5_000
    });

    expect(calls.map((call) => call.args)).toEqual([{ path: "a.txt" }, { path: "a.txt.bak" }]);
    expect(result).toMatchObject({ error: null, timedOut: false, result: { paths: ["a.txt", "a.txt.bak"] } });
    expect(result.logs).toBe("checked a.txt.bak {\n  \"ok\": true\n}");
  });

  it("exposes raw inputs as a frozen global without JS syntax parsing", async () => {
    const { callTool } = echoTools();
    const rawHtml = "<!doctype html><script>const x = `hello ${name}`;</script>";
    const result = await runCodeModeScript({
      code: `
        try { inputs.html = "mutated"; } catch {}
        return { html: inputs.html, frozen: Object.isFrozen(inputs) };
      `,
      toolNames: [],
      env: {},
      inputs: { html: rawHtml },
      callTool,
      timeoutMs: 5_000
    });

    expect(result).toMatchObject({ error: null, result: { html: rawHtml, frozen: true } });
  });

  it("exposes the shell environment as a read-only process.env", async () => {
    const { callTool } = echoTools();
    const result = await runCodeModeScript({
      code: `
        try { process.env.TASK_INPUT_DIR = "/elsewhere"; } catch {}
        return { input: process.env.TASK_INPUT_DIR, missing: process.env.NOPE ?? null };
      `,
      toolNames: [],
      env: { TASK_INPUT_DIR: "/task/input" },
      callTool,
      timeoutMs: 5_000
    });

    expect(result).toMatchObject({ error: null, result: { input: "/task/input", missing: null } });
  });

  it("runs tool calls the script starts together in parallel, up to the limit", async () => {
    let running = 0;
    let maxRunning = 0;
    const count = MAX_PARALLEL_TOOL_CALLS + 4;
    const result = await runCodeModeScript({
      code: `return (await Promise.all(Array.from({ length: ${count} }, (_, n) => tools.step({ n })))).map((out) => out.n);`,
      toolNames: ["step"],
      env: {},
      callTool: async (_name, args) => {
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return args;
      },
      timeoutMs: 5_000
    });

    expect(result.result).toEqual(Array.from({ length: count }, (_, n) => n));
    expect(maxRunning).toBe(MAX_PARALLEL_TOOL_CALLS);
  });

  it("waits for every parallel call in flight and skips queued ones on timeout", async () => {
    let started = 0;
    let finished = 0;
    const result = await runCodeModeScript({
      code: `await Promise.all(Array.from({ length: ${MAX_PARALLEL_TOOL_CALLS + 2} }, () => tools.slow({})));`,
      toolNames: ["slow"],
      env: {},
      callTool: async () => {
        started += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        finished += 1;
        return {};
      },
      timeoutMs: 100
    });

    expect(result.timedOut).toBe(true);
    expect(started).toBe(MAX_PARALLEL_TOOL_CALLS);
    expect(finished).toBe(MAX_PARALLEL_TOOL_CALLS);
  });

  it("lets the script catch a failed tool call", async () => {
    const { callTool } = echoTools();
    const result = await runCodeModeScript({
      code: "try { await tools.fail({}); } catch (error) { return error.message; }",
      toolNames: ["fail"],
      env: {},
      callTool,
      timeoutMs: 5_000
    });

    expect(result).toMatchObject({ error: null, result: "tool exploded" });
  });

  it("reports uncaught errors with the logs written before them", async () => {
    const result = await runCodeModeScript({
      code: "console.log('before'); undefinedFunction();",
      toolNames: [],
      env: {},
      callTool: async () => ({}),
      timeoutMs: 5_000
    });

    expect(result.logs).toBe("before");
    expect(result.error).toContain("ReferenceError");
    expect(result.error).toContain("exec.js:1:");
    expect(result.error).toContain("> 1 | console.log('before'); undefinedFunction();");
  });

  it("reports syntax errors with user-code line numbers and a source snippet", async () => {
    const result = await runCodeModeScript({
      code: [
        "const a = 1;",
        "const b = `hello` world;",
        "return a + b;"
      ].join("\n"),
      toolNames: [],
      env: {},
      callTool: async () => ({}),
      timeoutMs: 5_000
    });

    expect(result.error).toContain("SyntaxError");
    expect(result.error).toContain("exec.js:2:");
    expect(result.error).toContain("  1 | const a = 1;");
    expect(result.error).toContain("> 2 | const b = `hello` world;");
    expect(result.error).toContain("  3 | return a + b;");
    expect(result.error).toContain("^");
  });

  it("does not expose host functions beyond tools, console and process.env", async () => {
    const result = await runCodeModeScript({
      code: "return [typeof require, Object.keys(process).join(), typeof fetch, Object.isFrozen(tools)];",
      toolNames: ["read"],
      env: {},
      callTool: async () => ({}),
      timeoutMs: 5_000
    });

    expect(result.result).toEqual(["undefined", "env", "undefined", true]);
  });

  it("points a script at the right tool when it uses a name that does not exist", async () => {
    const result = await runCodeModeScript({
      code: "await tools.upload_file({});",
      toolNames: ["google_workspace__upload_file", "run_shell"],
      env: {},
      callTool: async () => ({}),
      timeoutMs: 5_000
    });

    expect(result.error).toContain("tools.upload_file does not exist. Did you mean tools.google_workspace__upload_file?");
  });

  it("stops a busy loop at the deadline and keeps the runtime usable", async () => {
    const stuck = await runCodeModeScript({ code: "while (true) {}", toolNames: [], env: {}, callTool: async () => ({}), timeoutMs: 200 });
    expect(stuck).toMatchObject({ timedOut: true, cancelled: false });

    const next = await runCodeModeScript({ code: "return 1 + 1;", toolNames: [], env: {}, callTool: async () => ({}), timeoutMs: 5_000 });
    expect(next.result).toBe(2);
  });

  it("stops a script waiting forever and does not start calls after the deadline", async () => {
    const { calls, callTool } = echoTools();
    const result = await runCodeModeScript({
      code: "await new Promise(() => {}); await tools.read({});",
      toolNames: ["read"],
      env: {},
      callTool,
      timeoutMs: 200
    });

    expect(result.timedOut).toBe(true);
    expect(calls).toEqual([]);

    const next = await runCodeModeScript({ code: "return 'ok';", toolNames: [], env: {}, callTool, timeoutMs: 5_000 });
    expect(next.result).toBe("ok");
  });

  it("waits for the tool call in flight before reporting a timeout", async () => {
    let finished = false;
    const result = await runCodeModeScript({
      code: "await tools.slow({}); await tools.slow({});",
      toolNames: ["slow"],
      env: {},
      callTool: async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        finished = true;
        return {};
      },
      timeoutMs: 100
    });

    expect(result.timedOut).toBe(true);
    expect(finished).toBe(true);
  });

  it("stops when the run is cancelled", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const result = await runCodeModeScript({
      code: "await new Promise(() => {});",
      toolNames: [],
      env: {},
      callTool: async () => ({}),
      timeoutMs: 5_000,
      signal: controller.signal
    });

    expect(result).toMatchObject({ cancelled: true, timedOut: false });
  });
});
