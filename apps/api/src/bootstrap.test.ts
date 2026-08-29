import { describe, expect, it } from 'vitest';
import type { CompatiblePool } from '../../../packages/db/src/client';
import { createApiBootstrap, type PoolFactory } from './bootstrap';

type FakePool = CompatiblePool & {
  endCalls: number;
  queries: string[];
};

function makeFakePool(): FakePool {
  const pool = {
    endCalls: 0,
    queries: [] as string[],
    async query(sql: unknown) {
      pool.queries.push(typeof sql === 'string' ? sql : '[query-config]');
      return { rows: [] };
    },
    async end() {
      pool.endCalls += 1;
    },
  } as unknown as FakePool;
  return pool;
}

describe('API bootstrap', () => {
  it('returns health-only app in development when DATABASE_URL is absent', async () => {
    let poolCreated = false;
    const poolFactory: PoolFactory = () => {
      poolCreated = true;
      return makeFakePool();
    };
    const bootstrap = createApiBootstrap({
      env: { NODE_ENV: 'development' },
      poolFactory,
    });

    expect(poolCreated).toBe(false);
    expect((await bootstrap.app.inject({ method: 'GET', url: '/health/live' })).statusCode).toBe(200);
    expect((await bootstrap.app.inject({ method: 'POST', url: '/auth/login' })).statusCode).toBe(404);
    await bootstrap.close();
  });

  it('fails in production when DATABASE_URL is absent', () => {
    expect(() => createApiBootstrap({
      env: { NODE_ENV: 'production', ALLOWED_ORIGIN: 'https://app.example.test' },
    })).toThrow('DATABASE_URL is required in production');
  });

  it('fails in production when ALLOWED_ORIGIN is absent', () => {
    expect(() => createApiBootstrap({
      env: { NODE_ENV: 'production', DATABASE_URL: 'postgres://db-user:db-password@db.example.test/pulseboard' },
    })).toThrow('ALLOWED_ORIGIN is required in production');
  });

  it('wires database-backed auth routes only on the DATABASE_URL path and closes the pool', async () => {
    const pool = makeFakePool();
    let receivedOptions: unknown;
    const poolFactory: PoolFactory = (options) => {
      receivedOptions = options;
      return pool;
    };
    const bootstrap = createApiBootstrap({
      env: {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://db-user:db-password@db.example.test/pulseboard',
        ALLOWED_ORIGIN: 'http://localhost:5173',
      },
      poolFactory,
    });

    const login = await bootstrap.app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: 'member@example.test', password: 'secret' },
    });

    expect(login.statusCode).toBe(401);
    expect(receivedOptions).toEqual({
      connectionString: 'postgres://db-user:db-password@db.example.test/pulseboard',
      ssl: true,
    });
    expect(pool.queries).toHaveLength(1);

    await bootstrap.close();
    expect(pool.endCalls).toBe(1);
  });

  it('does not include a database secret when pool bootstrap fails', () => {
    const secret = 'db-password-that-must-not-leak';
    const poolFactory: PoolFactory = () => {
      throw new Error(`driver rejected postgres://db-user:${secret}@db.example.test/pulseboard`);
    };

    let thrown: unknown;
    try {
      createApiBootstrap({
        env: {
          NODE_ENV: 'development',
          DATABASE_URL: `postgres://db-user:${secret}@db.example.test/pulseboard`,
        },
        poolFactory,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('PulseBoard API database bootstrap failed');
    expect((thrown as Error).message).not.toContain(secret);
  });
});
