import type { Pool } from 'pg';

/** The small part of node-postgres' Pool contract used by the repositories. */
export type CompatiblePool = Pick<Pool, 'query' | 'end'>;

export interface DbClient {
  readonly pool: CompatiblePool;
  close(): Promise<void>;
}

/**
 * Wrap a node-postgres-compatible pool without inspecting its configuration.
 * Closing is idempotent so callers can safely use it from test cleanup paths.
 */
export function createDbClient(pool: CompatiblePool): DbClient {
  let closed = false;

  return {
    pool,
    async close(): Promise<void> {
      if (closed) {
        return;
      }

      closed = true;
      await pool.end();
    },
  };
}
