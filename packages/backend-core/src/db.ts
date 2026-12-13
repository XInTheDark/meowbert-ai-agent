import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

export interface DatabaseOptions {
  connectionString: string;
  maxConnections: number;
}

export type QueryFn = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
) => Promise<QueryResult<T>>;

export interface Database {
  pool: Pool;
  query: QueryFn;
  queryWithRetry: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
    maxAttempts?: number
  ) => Promise<QueryResult<T>>;
  withConnection: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
  withTransaction: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
}

const TRANSIENT_PG_CODE_PREFIXES = ["08", "57P01", "57P03"];
const RETRY_DELAYS_MS = [200, 1_000, 3_000];

function isTransientError(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  if (!code) return false;
  return TRANSIENT_PG_CODE_PREFIXES.some((prefix) => code.startsWith(prefix));
}

function createPool(options: DatabaseOptions): Pool {
  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.maxConnections,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
  pool.on("error", (error) => {
    console.error("[db] Unexpected PostgreSQL pool error", error);
  });
  return pool;
}

/** Creates one process's PostgreSQL pool with the query and transaction helpers bound to it. */
export function createDatabase(options: DatabaseOptions): Database {
  const pool = createPool(options);

  const query: QueryFn = (text, params = []) => pool.query(text, params);

  async function queryWithRetry<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
    maxAttempts = 3
  ): Promise<QueryResult<T>> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await pool.query<T>(text, params);
      } catch (error) {
        if (attempt < maxAttempts && isTransientError(error)) {
          const delay = RETRY_DELAYS_MS[attempt - 1] ?? 3_000;
          console.warn(`[db] Transient error on attempt ${attempt}/${maxAttempts}, retrying in ${delay}ms…`, (error as Error).message);
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        throw error;
      }
    }
    throw new Error("[db] queryWithRetry: unreachable");
  }

  async function withConnection<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    const onClientError = (error: Error) => {
      console.error("[db] PostgreSQL client error while client is checked out", error);
    };
    client.on("error", onClientError);
    try {
      return await fn(client);
    } finally {
      client.off("error", onClientError);
      client.release();
    }
  }

  async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return withConnection(async (client) => {
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  }

  return { pool, query, queryWithRetry, withConnection, withTransaction };
}
