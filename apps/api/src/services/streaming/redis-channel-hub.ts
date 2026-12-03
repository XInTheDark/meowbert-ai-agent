import type { Redis } from "ioredis";
import { createRedisSubscriber } from "../../lib/redis.js";

type ChannelHandler = (message: string) => void;

// One Redis connection carries every live stream in this process. Each open tab holds at least two
// streams, and a connection per stream exhausts Redis clients long before it costs anything else.
let subscriber: Redis | null = null;
const handlersByChannel = new Map<string, Set<ChannelHandler>>();

function sharedSubscriber(): Redis {
  if (!subscriber) {
    subscriber = createRedisSubscriber();
    subscriber.on("message", (channel: string, message: string) => {
      for (const handler of handlersByChannel.get(channel) ?? []) handler(message);
    });
    subscriber.on("error", (error: Error) => console.error("[streams] Redis subscriber error", error));
  }
  return subscriber;
}

// Resolves once Redis has confirmed the subscription, so nothing published afterwards is missed.
export async function subscribeToChannel(channel: string, handler: ChannelHandler): Promise<() => void> {
  const handlers = handlersByChannel.get(channel) ?? new Set<ChannelHandler>();
  handlersByChannel.set(channel, handlers);
  handlers.add(handler);

  const unsubscribe = (): void => {
    if (!handlers.delete(handler) || handlers.size > 0 || handlersByChannel.get(channel) !== handlers) return;
    handlersByChannel.delete(channel);
    void subscriber?.unsubscribe(channel).catch(() => undefined);
  };

  try {
    await sharedSubscriber().subscribe(channel);
  } catch (error) {
    unsubscribe();
    throw error;
  }
  return unsubscribe;
}

export async function closeChannelHub(): Promise<void> {
  handlersByChannel.clear();
  const closing = subscriber;
  subscriber = null;
  await closing?.quit();
}
