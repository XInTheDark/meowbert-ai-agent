import type { FastifyReply, FastifyRequest } from "fastify";

// Keeps proxies from closing a quiet stream. The browser also watches for these to notice a
// connection that died without closing, such as after a laptop sleeps.
export const STREAM_PING_INTERVAL_MS = 20_000;

export interface ServerSentEventStream {
  isOpen: () => boolean;
  send: (eventName: string, data: unknown) => void;
  // For payloads that are already serialized.
  sendRaw: (eventName: string, data: string) => void;
  close: () => void;
}

export function openServerSentEvents(request: FastifyRequest, reply: FastifyReply): ServerSentEventStream {
  reply.hijack();
  const stream = reply.raw;
  stream.setHeader("Content-Type", "text/event-stream");
  stream.setHeader("Cache-Control", "no-cache, no-transform");
  stream.setHeader("Connection", "keep-alive");
  stream.setHeader("X-Accel-Buffering", "no");

  const origin = request.headers.origin;
  if (origin) {
    stream.setHeader("Access-Control-Allow-Origin", origin);
    stream.setHeader("Access-Control-Allow-Credentials", "true");
  }
  stream.flushHeaders();

  const isOpen = (): boolean => !stream.destroyed && !stream.writableEnded;
  const sendRaw = (eventName: string, data: string): void => {
    if (isOpen()) stream.write(`event: ${eventName}\ndata: ${data}\n\n`);
  };
  const pingTimer = setInterval(() => sendRaw("ping", "{}"), STREAM_PING_INTERVAL_MS);
  pingTimer.unref();
  stream.on("close", () => clearInterval(pingTimer));

  return {
    isOpen,
    sendRaw,
    send: (eventName, data) => sendRaw(eventName, JSON.stringify(data)),
    close: () => {
      clearInterval(pingTimer);
      if (!stream.writableEnded) stream.end();
    }
  };
}
