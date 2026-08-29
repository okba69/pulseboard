import { Pool, type PoolConfig } from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  createAuthRepository,
  createDbClient,
  createInvitationRepository,
  createWorkspaceRepository,
  type CompatiblePool,
  type DbClient,
} from '../../../packages/db/src';
import { createAuthService } from './auth/service';
import { buildApp } from './app';
import { loadConfig, type ApiConfig } from './config';

export type PoolFactory = (options: Pick<PoolConfig, 'connectionString' | 'ssl'>) => CompatiblePool;

export interface ApiBootstrapOptions {
  env?: Readonly<Record<string, string | undefined>>;
  poolFactory?: PoolFactory;
}

export interface ApiBootstrap {
  app: FastifyInstance;
  config: ApiConfig;
  close(): Promise<void>;
}

const defaultPoolFactory: PoolFactory = (options) => new Pool(options);

function closeClientAfterBootstrapFailure(client: DbClient): void {
  void client.close().catch(() => {
    // The original bootstrap error is intentionally preserved and remains safe.
  });
}

/**
 * Builds the API from explicit server-side dependencies.
 *
 * Development without DATABASE_URL deliberately returns a health-only app. No
 * repository is constructed and no database connection is attempted in that
 * path. Production configuration is validated before any pool is created.
 */
export function createApiBootstrap(options: ApiBootstrapOptions = {}): ApiBootstrap {
  const config = loadConfig(options.env);
  if (config.databaseUrl === undefined) {
    const app = buildApp();
    return {
      app,
      config,
      close: () => app.close(),
    };
  }

  let pool: CompatiblePool;
  try {
    pool = (options.poolFactory ?? defaultPoolFactory)({
      connectionString: config.databaseUrl,
      ssl: true,
    });
  } catch {
    // Pool/driver messages can include the full connection string.
    throw new Error('PulseBoard API database bootstrap failed');
  }

  const client = createDbClient(pool);
  try {
    const authRepository = createAuthRepository(client);
    const workspaceRepository = createWorkspaceRepository(client);
    const invitationRepository = createInvitationRepository(client);
    const authService = createAuthService({ repository: authRepository });
    const app = buildApp({
      authService,
      workspaceRepository,
      invitationRepository,
      environment: config.environment,
      allowedOrigin: config.allowedOrigin,
    });

    let closed = false;
    return {
      app,
      config,
      async close(): Promise<void> {
        if (closed) {
          return;
        }
        closed = true;
        try {
          await app.close();
        } finally {
          try {
            await client.close();
          } catch {
            throw new Error('PulseBoard API database shutdown failed');
          }
        }
      },
    };
  } catch (error) {
    closeClientAfterBootstrapFailure(client);
    throw error;
  }
}
