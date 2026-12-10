import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));
vi.mock("electron", () => ({ app: { getPath: () => state.root }, safeStorage: { isEncryptionAvailable: () => false } }));

import { saveBridgeSettings } from "../state";
import { startConfiguredBridgeServer, stopBridgeServer } from "./bridge-service";

state.root = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-bridge-"));
afterAll(async () => {
  await stopBridgeServer();
  await fs.rm(state.root, { recursive: true, force: true });
});

// Never the default port: a running desktop app may already hold it.
async function findFreePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

it("leaves a bridge that was never set up alone", async () => {
  await startConfiguredBridgeServer();
  await expect(fs.access(path.join(state.root, "desktop-state.json"))).rejects.toThrow();
});

it("listens at launch once the bridge has been set up", async () => {
  const port = await findFreePort();
  await saveBridgeSettings({ preferredPort: port });
  await startConfiguredBridgeServer();
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST" });
  expect(response.status).toBe(401);
});
