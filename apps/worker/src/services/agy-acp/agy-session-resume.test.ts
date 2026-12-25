import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeAgyPrefixFingerprint } from "./agy-prefix-fingerprint.js";
import type { AgySessionSnapshot, AgySessionSnapshotMeta } from "./agy-session-snapshots.js";

const mocks = vi.hoisted(() => ({
  meta: null as AgySessionSnapshotMeta | null,
  snapshot: null as AgySessionSnapshot | null
}));

vi.mock("./agy-session-snapshots.js", () => ({
  deleteAgySessionSnapshot: vi.fn(async () => undefined),
  peekAgySessionSnapshotMeta: vi.fn(async () => mocks.meta),
  pruneExpiredAgySessionSnapshots: vi.fn(async () => 0),
  saveAgySessionSnapshot: vi.fn(async () => undefined),
  takeAgySessionSnapshot: vi.fn(async () => {
    const taken = mocks.snapshot;
    mocks.snapshot = null;
    return taken;
  })
}));

const {
  hasKeptAgySession,
  peekKeptAgySessionCredential,
  takeKeptAgySession
} = await import("./agy-session-resume.js");

const requestBody = {
  instructions: "Workspace rules",
  input: [
    { role: "user", content: "Hello" },
    { role: "user", content: "Follow-up" }
  ]
};

function makeSnapshot(): AgySessionSnapshot {
  return {
    taskId: "task-1",
    credentialId: "cred-1",
    acpSessionId: "sess-1",
    agyModel: "gemini",
    agyThinkingLevel: "high",
    webSearch: false,
    profileRootDir: "/tmp/meowbert-agy-run-abc",
    lastInputLength: 1,
    prefixFingerprint: computeAgyPrefixFingerprint(requestBody, 1),
    ownedTail: { callIds: ["call-1"], hasText: false },
    conversationArchive: Buffer.from("gz"),
    expiresAt: new Date(Date.now() + 60_000)
  };
}

describe("agy session resume", () => {
  beforeEach(() => {
    const snapshot = makeSnapshot();
    mocks.snapshot = snapshot;
    mocks.meta = {
      credentialId: snapshot.credentialId,
      agyModel: snapshot.agyModel,
      agyThinkingLevel: snapshot.agyThinkingLevel,
      webSearch: snapshot.webSearch,
      lastInputLength: snapshot.lastInputLength,
      prefixFingerprint: snapshot.prefixFingerprint
    };
  });

  it("only matches kept sessions and their account when model, settings, and prefix fit", async () => {
    const matching = { agyModel: "gemini", agyThinkingLevel: "high", webSearch: false, currentInputLength: 2, requestBody };
    expect(await hasKeptAgySession("task-1", matching)).toBe(true);
    expect(await peekKeptAgySessionCredential("task-1", matching)).toBe("cred-1");

    expect(await hasKeptAgySession("task-1", { ...matching, agyModel: "other" })).toBe(false);
    expect(await peekKeptAgySessionCredential("task-1", { ...matching, webSearch: true })).toBeNull();
    expect(await peekKeptAgySessionCredential("task-1", {
      ...matching,
      requestBody: { ...requestBody, instructions: "Changed" }
    })).toBeNull();
    // Reordered keys (e.g. after PostgreSQL jsonb round-trip) must still match the stored fingerprint.
    expect(await peekKeptAgySessionCredential("task-1", {
      ...matching,
      requestBody: {
        instructions: "Workspace rules",
        input: [
          { content: "Hello", role: "user" },
          { content: "Follow-up", role: "user" }
        ]
      }
    })).toBe("cred-1");
  });

  it("returns the snapshot when criteria fit and reports the miss reason otherwise", async () => {
    const matching = {
      agyModel: "gemini",
      agyThinkingLevel: "high",
      webSearch: false,
      credentialId: "cred-1",
      currentInputLength: 2,
      requestBody
    };
    const hit = await takeKeptAgySession("task-1", matching);
    expect(hit.missReason).toBeNull();
    expect(hit.snapshot?.acpSessionId).toBe("sess-1");

    // Consumed once.
    expect(await takeKeptAgySession("task-1", matching)).toEqual({ snapshot: null, missReason: "none kept" });

    mocks.snapshot = makeSnapshot();
    expect(await takeKeptAgySession("task-1", { ...matching, credentialId: "cred-2" })).toEqual({
      snapshot: null,
      missReason: "account changed"
    });
  });
});
