import { describe, expect, it, vi } from 'vitest';
import {
  provisionFirstWorkspace,
  type ProvisionClient,
  type ProvisionPool,
} from './provision';

const password = 'local-bootstrap-password';
const baseEnv = {
  DATABASE_URL: 'postgres://db-user:***@db.example.test/pulseboard',
  PULSEBOARD_BOOTSTRAP_EMAIL: ' Admin@Example.TEST ',
  PULSEBOARD_BOOTSTRAP_DISPLAY_NAME: 'Admin',
  PULSEBOARD_BOOTSTRAP_PASSWORD: password,
  PULSEBOARD_BOOTSTRAP_WORKSPACE_SLUG: 'client',
  PULSEBOARD_BOOTSTRAP_WORKSPACE_NAME: 'Client Workspace',
};

type QueryCall = { sql: string; values: readonly unknown[] | undefined };

function makePool(query: ProvisionClient['query']): ProvisionPool & {
  calls: QueryCall[];
  releaseCalls: number;
  endCalls: number;
} {
  const calls: QueryCall[] = [];
  let releaseCalls = 0;
  let endCalls = 0;
  const client: ProvisionClient = {
    async query<T>(sql: string, values?: readonly unknown[]) {
      calls.push({ sql, values });
      return query<T>(sql, values);
    },
    release() {
      releaseCalls += 1;
    },
  };
  return {
    calls,
    get releaseCalls() { return releaseCalls; },
    get endCalls() { return endCalls; },
    async connect() { return client; },
    async end() { endCalls += 1; },
  };
}

function successfulQuery<T>(sql: string): Promise<{ rows: T[] }> {
  if (sql.includes('RETURNING id')) {
    return Promise.resolve({ rows: [{ id: sql.includes('workspaces') ? 'workspace-1' : 'user-1' }] as T[] });
  }
  return Promise.resolve({ rows: [] as T[] });
}

describe('first workspace provisioning', () => {
  it('validates all required environment values before opening a pool', async () => {
    const poolFactory = vi.fn();
    const secret = 'must-not-appear';

    await expect(provisionFirstWorkspace({
      env: { ...baseEnv, PULSEBOARD_BOOTSTRAP_PASSWORD: undefined, DATABASE_URL: undefined },
      poolFactory,
    })).rejects.toThrow('Provisioning configuration is invalid');

    expect(poolFactory).not.toHaveBeenCalled();
    try {
      await provisionFirstWorkspace({
        env: { ...baseEnv, PULSEBOARD_BOOTSTRAP_PASSWORD: undefined, DATABASE_URL: undefined },
        poolFactory,
      });
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it('hashes the password, normalizes email, and commits workspace owner membership atomically', async () => {
    const pool = makePool(successfulQuery);
    const hashPassword = vi.fn(async (value: string) => {
      expect(value).toBe(password);
      return 'scrypt-password-hash';
    });
    let poolOptions: unknown;
    const result = await provisionFirstWorkspace({
      env: baseEnv,
      poolFactory: (options) => {
        poolOptions = options;
        return pool;
      },
      hashPassword,
    });

    expect(result).toEqual({ workspaceId: 'workspace-1' });
    expect(poolOptions).toEqual({
      connectionString: baseEnv.DATABASE_URL,
      ssl: true,
    });
    expect(hashPassword).toHaveBeenCalledWith(password);
    expect(pool.calls.map(({ sql }) => sql.trim().split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'BEGIN',
      'SELECT id FROM',
      'SELECT id FROM',
      'INSERT INTO workspaces',
      'INSERT INTO users',
      'INSERT INTO memberships',
      'COMMIT',
    ]);
    expect(pool.calls[2]?.values).toEqual(['admin@example.test']);
    expect(pool.calls[4]?.values).toEqual(['admin@example.test', 'Admin', 'scrypt-password-hash']);
    expect(pool.calls[5]?.values).toEqual(['workspace-1', 'user-1']);
    expect(pool.releaseCalls).toBe(1);
    expect(pool.endCalls).toBe(1);
    expect(pool.calls.some(({ sql }) => /CREATE\s+(TABLE|SCHEMA)/i.test(sql))).toBe(false);
  });

  it('rolls back and emits a generic error without logging or exposing a password', async () => {
    const pool = makePool(async <T>(sql: string) => {
      if (sql === 'BEGIN') return { rows: [] as T[] };
      if (sql.includes('FROM users')) throw new Error(`database rejected ${password}`);
      return { rows: [] as T[] };
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(provisionFirstWorkspace({
      env: baseEnv,
      poolFactory: () => pool,
      hashPassword: async () => 'hash',
    })).rejects.toThrow('Workspace provisioning failed');

    expect(pool.calls.map(({ sql }) => sql)).toContain('ROLLBACK');
    expect(pool.releaseCalls).toBe(1);
    expect(pool.endCalls).toBe(1);
    expect(log.mock.calls.flat().join(' ')).not.toContain(password);
    expect(error.mock.calls.flat().join(' ')).not.toContain(password);
    log.mockRestore();
    error.mockRestore();
  });

  it('fails generically and rolls back when workspace slug or email already exists', async () => {
    const pool = makePool(async <T>(sql: string) => {
      if (sql.includes('FROM workspaces')) return { rows: [{ id: 'existing-workspace' }] as T[] };
      return { rows: [] as T[] };
    });

    await expect(provisionFirstWorkspace({
      env: baseEnv,
      poolFactory: () => pool,
      hashPassword: async () => 'hash',
    })).rejects.toThrow('Workspace or bootstrap user already exists');

    expect(pool.calls.map(({ sql }) => sql)).not.toContainEqual(expect.stringContaining('INSERT INTO'));
    expect(pool.calls.map(({ sql }) => sql)).toContain('ROLLBACK');
    expect(pool.endCalls).toBe(1);
  });

  it('checks the normalized email identity before inserting a bootstrap user', async () => {
    const pool = makePool(async <T>(sql: string) => {
      if (sql.includes('FROM users')) return { rows: [{ id: 'existing-user' }] as T[] };
      return { rows: [] as T[] };
    });

    await expect(provisionFirstWorkspace({
      env: baseEnv,
      poolFactory: () => pool,
      hashPassword: async () => 'hash',
    })).rejects.toThrow('Workspace or bootstrap user already exists');

    expect(pool.calls.map(({ sql }) => sql)).not.toContainEqual(expect.stringContaining('INSERT INTO'));
    expect(pool.calls.map(({ sql }) => sql)).toContain('ROLLBACK');
    expect(pool.endCalls).toBe(1);
  });
});
