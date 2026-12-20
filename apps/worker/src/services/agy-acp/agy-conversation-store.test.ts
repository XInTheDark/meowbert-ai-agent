import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgyConversationUsageSource, resolveAgyConversationDbPath } from "./agy-conversation-store.js";

function varint(value: number): number[] {
  const bytes: number[] = [];
  let rest = BigInt(value);
  do {
    const byte = Number(rest & 0x7fn);
    rest >>= 7n;
    bytes.push(rest > 0n ? byte | 0x80 : byte);
  } while (rest > 0n);
  return bytes;
}

function varintField(fieldNumber: number, value: number): number[] {
  return [...varint(fieldNumber << 3), ...varint(value)];
}

function messageField(fieldNumber: number, body: number[]): number[] {
  return [...varint((fieldNumber << 3) | 2), ...varint(body.length), ...body];
}

function timestamp(ms: number): number[] {
  return [...varintField(1, Math.floor(ms / 1000)), ...varintField(2, (ms % 1000) * 1_000_000)];
}

interface StepUsage {
  uncached: number;
  cached?: number;
  output: number;
  thought?: number;
}

// Mirrors the step metadata agy 1.5.22 writes: created (1), finished (7), usage (9), plus fields the reader skips.
function stepMetadata(input: { startedAtMs: number; finishedAtMs?: number; usage?: StepUsage }): Uint8Array {
  const usage = input.usage
    ? messageField(9, [
        ...varintField(1, 1532),
        ...varintField(2, input.usage.uncached),
        ...varintField(3, input.usage.output),
        ...(input.usage.cached ? varintField(5, input.usage.cached) : []),
        ...messageField(7, [...Buffer.from("response-id")]),
        ...varintField(9, input.usage.thought ?? 0)
      ])
    : [];
  return Uint8Array.from([
    ...messageField(1, timestamp(input.startedAtMs)),
    ...varintField(3, 2),
    ...(input.finishedAtMs === undefined ? [] : messageField(7, timestamp(input.finishedAtMs))),
    ...usage,
    ...messageField(12, [...Buffer.from("trajectory")])
  ]);
}

describe("createAgyConversationUsageSource", () => {
  let directory: string;
  let dbPath: string;
  let database: DatabaseSync;

  function writeStep(index: number, metadata: Uint8Array): void {
    database.prepare("INSERT OR REPLACE INTO steps (idx, metadata) VALUES (?, ?)").run(index, metadata);
  }

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "agy-store-test-"));
    dbPath = path.join(directory, "session.db");
    database = new DatabaseSync(dbPath);
    database.exec("PRAGMA journal_mode = WAL; CREATE TABLE steps (idx integer PRIMARY KEY, metadata blob)");
  });

  afterEach(async () => {
    database.close();
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("returns each finished model request once, while agy still has the database open", async () => {
    const source = createAgyConversationUsageSource(dbPath);
    writeStep(0, stepMetadata({ startedAtMs: 1_000 }));
    writeStep(1, stepMetadata({ startedAtMs: 2_000, finishedAtMs: 7_000, usage: { uncached: 9460, output: 267, thought: 211 } }));
    writeStep(2, stepMetadata({ startedAtMs: 7_100, finishedAtMs: 7_200 }));

    expect(await source.readNewRequests()).toEqual([{
      stepIndex: 1,
      counts: { inputTokens: 9460, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 267, reasoningTokens: 211 },
      uncachedInputTokens: 9460,
      startedAtMs: 2_000,
      finishedAtMs: 7_000
    }]);

    writeStep(3, stepMetadata({ startedAtMs: 8_000, finishedAtMs: 12_000, usage: { uncached: 2591, cached: 7234, output: 104 } }));
    const next = await source.readNewRequests();
    expect(next.map((request) => request.stepIndex)).toEqual([3]);
    expect(next[0]!.counts).toMatchObject({ inputTokens: 9825, cachedInputTokens: 7234 });
    expect(await source.readNewRequests()).toEqual([]);
  });

  it("picks up a request whose usage agy records after the step was first listed", async () => {
    const source = createAgyConversationUsageSource(dbPath);
    writeStep(1, stepMetadata({ startedAtMs: 2_000 }));
    writeStep(2, stepMetadata({ startedAtMs: 3_000, finishedAtMs: 3_500 }));
    expect(await source.readNewRequests()).toEqual([]);

    writeStep(1, stepMetadata({ startedAtMs: 2_000, finishedAtMs: 2_900, usage: { uncached: 500, output: 20 } }));
    expect((await source.readNewRequests()).map((request) => request.stepIndex)).toEqual([1]);
  });

  it("returns nothing when the database is missing or not agy's", async () => {
    expect(await createAgyConversationUsageSource(path.join(directory, "absent.db")).readNewRequests()).toEqual([]);
    const otherPath = path.join(directory, "other.db");
    await fs.writeFile(otherPath, "not a database");
    expect(await createAgyConversationUsageSource(otherPath).readNewRequests()).toEqual([]);
  });
});

describe("resolveAgyConversationDbPath", () => {
  it("builds the path for a session id and rejects ids that could leave the conversations folder", () => {
    expect(resolveAgyConversationDbPath("/home/agy", "82582976-a0bd-42d1-b4cf-3b148683b1d0"))
      .toBe("/home/agy/.gemini/antigravity-cli/conversations/82582976-a0bd-42d1-b4cf-3b148683b1d0.db");
    expect(resolveAgyConversationDbPath("/home/agy", "../../etc/passwd")).toBeNull();
  });
});
