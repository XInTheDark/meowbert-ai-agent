import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { archiveAgyConversation, restoreAgyConversation } from "./agy-conversation-archive.js";

const SESSION_ID = "aa97ecdc-390b-402e-b670-08a0c2187fcd";
const homes: string[] = [];

async function makeHome(): Promise<{ home: string; dbPath: string }> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-agy-archive-test-"));
  homes.push(home);
  const dbPath = path.join(home, ".gemini", "antigravity-cli", "conversations", `${SESSION_ID}.db`);
  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  return { home, dbPath };
}

afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => fs.rm(home, { recursive: true, force: true })));
});

describe("agy conversation archive", () => {
  it("round-trips a conversation into another home, with the empty log a usage read leaves behind", async () => {
    const source = await makeHome();
    await fs.writeFile(source.dbPath, "conversation-bytes");
    await fs.writeFile(`${source.dbPath}-wal`, "");

    const archive = await archiveAgyConversation(source.home, SESSION_ID);
    expect(archive).not.toBeNull();

    const target = await makeHome();
    expect(await restoreAgyConversation(target.home, SESSION_ID, archive!)).toBe(true);
    expect(await fs.readFile(target.dbPath, "utf8")).toBe("conversation-bytes");
  });

  it("keeps nothing when agy left writes outside the database file, or there is no conversation", async () => {
    const pending = await makeHome();
    await fs.writeFile(pending.dbPath, "conversation-bytes");
    await fs.writeFile(`${pending.dbPath}-wal`, "unmerged");
    expect(await archiveAgyConversation(pending.home, SESSION_ID)).toBeNull();

    const empty = await makeHome();
    expect(await archiveAgyConversation(empty.home, SESSION_ID)).toBeNull();
  });
});
