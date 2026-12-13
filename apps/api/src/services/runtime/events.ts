import { createTaskEventAppender } from "@meowbert/backend-core/task-events";
import * as db from "../../lib/db.js";
import { redis } from "../../lib/redis.js";

export const appendTaskEvent = createTaskEventAppender({
  db,
  publish: (channel, message) => redis.publish(channel, message)
});
