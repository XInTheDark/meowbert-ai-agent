import Fastify from "fastify";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const redisState = vi.hoisted(() => ({ subscribers: [] as Array<EventEmitter & { subscribe: ReturnType<typeof vi.fn>; unsubscribe: ReturnType<typeof vi.fn>; quit: ReturnType<typeof vi.fn> }> }));

vi.mock("../../lib/redis.js", () => ({
  createRedisSubscriber: () => {
    const subscriber = Object.assign(new EventEmitter(), {
      subscribe: vi.fn(async () => 1),
      unsubscribe: vi.fn(async () => 0),
      quit: vi.fn(async () => "OK")
    });
    redisState.subscribers.push(subscriber);
    return subscriber;
  }
}));
vi.mock("../../lib/db.js", () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock("../../services/admin/admin-settings.js", () => ({ getAdminSettings: async () => ({ debugMode: true }) }));
vi.mock("../../services/auth/scoped-access-tickets.js", () => ({
  issueScopedAccessTicket: vi.fn(),
  verifyScopedAccessTicket: async () => ({ userId: "user-1" })
}));
vi.mock("../../services/tasks/task-history-reader.js", () => ({ readTaskPayloads: async (_id: string, _kind: string, rows: unknown[]) => rows }));
vi.mock("../../services/tasks/task-viewers.js", () => ({ trackTaskViewer: () => () => undefined }));
vi.mock("../../services/workspaces/workspace-access.js", () => ({ assertTaskMember: async () => undefined }));

import { query } from "../../lib/db.js";
import { closeChannelHub } from "../../services/streaming/redis-channel-hub.js";
import { registerTaskEventRoutes } from "./event-routes.js";

const taskId = "11111111-1111-4111-8111-111111111111";
let app: ReturnType<typeof Fastify>;
let baseUrl: string;

beforeEach(async () => {
  redisState.subscribers.length = 0;
  app = Fastify({ forceCloseConnections: true });
  app.decorate("authenticate", async () => undefined);
  await registerTaskEventRoutes(app);
  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await closeChannelHub();
});

const open = (controller: AbortController) =>
  fetch(`${baseUrl}/api/tasks/${taskId}/events/stream?ticket=t&replayLimit=5`, { signal: controller.signal });

async function readUntil(response: Response, text: string): Promise<string> {
  const reader = response.body!.getReader();
  let received = "";
  while (!received.includes(text)) received += new TextDecoder().decode((await reader.read()).value);
  return received;
}

function publish(data: unknown): void {
  const subscribedChannel = String(redisState.subscribers[0].subscribe.mock.calls[0][0]);
  redisState.subscribers[0].emit("message", subscribedChannel, JSON.stringify(data));
}

it("delivers an event published while recent events are still being replayed", async () => {
  vi.mocked(query).mockImplementation(async () => {
    publish({ id: "live", type: "log", payload: { text: "published during replay" } });
    return { rows: [{ id: "old", type: "log", payload_json: {}, created_at: "2026-12-03T00:00:00Z" }] } as never;
  });
  const controller = new AbortController();
  const received = await readUntil(await open(controller), "published during replay");
  expect(received.indexOf('"old"')).toBeLessThan(received.indexOf('"live"'));
  controller.abort();
});

it("shares one Redis connection and unsubscribes after the last viewer leaves", async () => {
  vi.mocked(query).mockResolvedValue({ rows: [] } as never);
  const first = new AbortController();
  const second = new AbortController();
  await readUntil(await open(first), "ready");
  await readUntil(await open(second), "ready");
  expect(redisState.subscribers).toHaveLength(1);
  const [subscriber] = redisState.subscribers;

  first.abort();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(subscriber.unsubscribe).not.toHaveBeenCalled();
  second.abort();
  await vi.waitFor(() => expect(subscriber.unsubscribe).toHaveBeenCalledTimes(1));
});
