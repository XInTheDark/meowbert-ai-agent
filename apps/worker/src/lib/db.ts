import { createDatabase } from "@meowbert/backend-core/db";
import { config } from "./config.js";

export const { pool, query, queryWithRetry, withConnection, withTransaction } = createDatabase({
  connectionString: config.db.url,
  maxConnections: 20
});
