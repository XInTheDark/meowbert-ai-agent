import { query } from "../../lib/db.js";

/** How delivering a task result to one connector went. */
export interface ConnectorDeliveryResult<TChannel extends string> {
  status: "sent" | "skipped" | "failed";
  channel: TChannel;
  detail?: string;
  externalMessageId?: string | null;
}

export function deliverySkipped<TChannel extends string>(channel: TChannel, detail: string): ConnectorDeliveryResult<TChannel> {
  return { status: "skipped", channel, detail };
}

export function deliveryFailed<TChannel extends string>(channel: TChannel, detail: string): ConnectorDeliveryResult<TChannel> {
  return { status: "failed", channel, detail };
}

export function deliverySent<TChannel extends string>(channel: TChannel, externalMessageId: string): ConnectorDeliveryResult<TChannel> {
  return { status: "sent", channel, externalMessageId };
}

/** Splits text into chunks no longer than `maxLength`, preferring line breaks, then spaces. */
export function splitTextIntoChunks(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      chunks.push(remaining);
      break;
    }

    let splitAt = remaining.lastIndexOf("\n", maxLength);
    if (splitAt <= 0) {
      splitAt = remaining.lastIndexOf(" ", maxLength);
    }
    if (splitAt <= 0) {
      splitAt = maxLength;
    }

    chunks.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }

  return chunks.filter((chunk) => chunk.length > 0);
}

/** Sends each chunk in order and returns the id of the last message the service reported, if any. */
export async function sendChunks(chunks: string[], sendChunk: (chunk: string) => Promise<string | null>): Promise<string | null> {
  let lastOutboundMessageId: string | null = null;
  for (const chunk of chunks) {
    const outboundMessageId = await sendChunk(chunk);
    if (outboundMessageId) {
      lastOutboundMessageId = outboundMessageId;
    }
  }
  return lastOutboundMessageId;
}

/** Links a sent message to the task, so replies to it continue that task. */
export async function upsertOutboundMessageLink(input: {
  threadId: string;
  externalMessageId: string;
  taskId: string;
}): Promise<void> {
  await query(
    `INSERT INTO connector_message_links (thread_id, external_message_id, direction, task_id)
     VALUES ($1, $2, 'outbound', $3)
     ON CONFLICT (thread_id, external_message_id)
     DO UPDATE SET
       direction = EXCLUDED.direction,
       task_id = EXCLUDED.task_id`,
    [input.threadId, input.externalMessageId, input.taskId]
  );
}

/** Records a failed delivery on the task as an error event keyed by connector, e.g. `discordError`. */
export async function recordDeliveryError(taskId: string, errorKey: string, message: string): Promise<void> {
  await query(
    `INSERT INTO task_events (task_id, type, payload_json)
     VALUES ($1, 'error', $2::jsonb)`,
    [taskId, JSON.stringify({ [errorKey]: message })]
  );
}

/** Runs a delivery attempt; a thrown error is recorded on the task and reported as a failed delivery. */
export async function attemptDelivery<TChannel extends string>(input: {
  channel: TChannel;
  taskId: string;
  errorKey: string;
  deliver: () => Promise<ConnectorDeliveryResult<TChannel>>;
}): Promise<ConnectorDeliveryResult<TChannel>> {
  try {
    return await input.deliver();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordDeliveryError(input.taskId, input.errorKey, message);
    return deliveryFailed(input.channel, message);
  }
}
