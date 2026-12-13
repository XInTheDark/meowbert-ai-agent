import {
  TASK_EVENT_CHANNEL_PREFIX,
  WORKSPACE_NOTIFICATION_CHANNEL_PREFIX,
  type TaskEventPayload,
  type TaskEventType
} from "@meowbert/shared";
import type { QueryFn } from "./db.js";

export interface TaskEventDeps {
  db: { query: QueryFn };
  publish: (channel: string, message: string) => Promise<unknown>;
}

export type AppendTaskEvent = (taskId: string, type: TaskEventType, payload: Record<string, unknown>) => Promise<void>;

/** Stores a task event and publishes it to the task's live stream, and notifications to the workspace's. */
export function createTaskEventAppender(deps: TaskEventDeps): AppendTaskEvent {
  async function publishWorkspaceNotification(taskId: string, message: string): Promise<void> {
    try {
      const workspaceResult = await deps.db.query<{ workspace_id: string }>(
        `SELECT workspace_id
           FROM tasks
          WHERE id = $1`,
        [taskId]
      );
      const workspaceId = workspaceResult.rows[0]?.workspace_id;
      if (workspaceId) {
        await deps.publish(`${WORKSPACE_NOTIFICATION_CHANNEL_PREFIX}${workspaceId}`, message);
      }
    } catch (error) {
      console.error("Failed to publish workspace notification event", error);
    }
  }

  return async (taskId, type, payload) => {
    // Clients resume a dropped stream from the newest event's created_at, so live events carry the
    // database's timestamp rather than this process's clock, which can run ahead of it.
    const insertRes = await deps.db.query<{ id: string; created_at: Date | string }>(
      `INSERT INTO task_events (task_id, type, payload_json)
       VALUES ($1, $2, $3::jsonb)
       RETURNING id, created_at`,
      [taskId, type, JSON.stringify(payload)]
    );
    const eventId = insertRes.rows[0]?.id;
    if (!eventId) {
      throw new Error("Failed to create task event");
    }
    const event: TaskEventPayload = {
      id: eventId,
      taskId,
      type,
      payload,
      createdAt: new Date(insertRes.rows[0].created_at).toISOString()
    };
    const message = JSON.stringify(event);
    await deps.publish(`${TASK_EVENT_CHANNEL_PREFIX}${taskId}`, message);
    if (type === "notification") {
      await publishWorkspaceNotification(taskId, message);
    }
  };
}
