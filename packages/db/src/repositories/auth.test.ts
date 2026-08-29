import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { newDb, DataType, type IMemoryDb } from 'pg-mem';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type DbClient } from '../client';
import { createWorkspaceRepository } from './workspaces';
import {
  createAuthRepository,
  type AuthRepository,
} from './auth';

const migrationSql = readFileSync(
  new URL('../../migrations/0001_initial_schema.sql', import.meta.url),
  'utf8',
);

let db: IMemoryDb;
let pool: Pool;
let client: DbClient;
let repository: AuthRepository;

function uuid(): string {
  return randomUUID();
}

async function applyMigration(): Promise<void> {
  db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.registerFunction({
    name: 'gen_random_uuid',
    args: [],
    returns: DataType.uuid,
    implementation: uuid,
    impure: true,
  });
  db.public.registerFunction({
    name: 'trim',
    args: [DataType.text],
    returns: DataType.text,
    implementation: (value: string) => value.trim(),
  });
  const adapter = db.adapters.createPg();
  pool = new adapter.Pool();
  await pool.query(migrationSql);
  client = createDbClient(pool);
  repository = createAuthRepository(client);
}

describe('workspace/user-scoped auth repositories', () => {
  beforeEach(async () => {
    await applyMigration();
  });

  afterEach(async () => {
    await client.close();
  });

  it('finds a login user by case-insensitive email without exposing unrelated user fields', async () => {
    const workspaces = createWorkspaceRepository(client);
    const user = await workspaces.createUser(
      'Member@Example.Test',
      'Member',
      'scrypt$fixture$hash',
    );

    const found = await repository.findUserForLogin(' member@example.test ');

    expect(found).toEqual({
      id: user.id,
      email: 'member@example.test',
      display_name: 'Member',
      password_hash: 'scrypt$fixture$hash',
      auth_provider: 'local',
      disabled_at: null,
    });
    expect(found).not.toHaveProperty('auth_subject');
    expect(found).not.toHaveProperty('created_at');
  });

  it('scopes login lookup to the exact normalized email identity', async () => {
    const workspaces = createWorkspaceRepository(client);
    await workspaces.createUser('one@example.test', 'One', 'hash-one');
    await workspaces.createUser('two@example.test', 'Two', 'hash-two');

    await expect(repository.findUserForLogin('missing@example.test')).resolves.toBeNull();
    await expect(repository.findUserForLogin('TWO@EXAMPLE.TEST')).resolves.toMatchObject({
      email: 'two@example.test',
      id: expect.any(String),
    });
  });

  it('creates sessions without returning their token hash', async () => {
    const workspaces = createWorkspaceRepository(client);
    const user = await workspaces.createUser('member@example.test', 'Member', 'hash');
    const expiresAt = new Date('2026-09-01T00:00:00.000Z');

    const created = await repository.createSession(user.id, 'session-token-hash', expiresAt);

    expect(created).toMatchObject({ id: expect.any(String), expiresAt });
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.lastSeenAt).toBeInstanceOf(Date);
    expect(created).not.toHaveProperty('token_hash');
    expect(JSON.stringify(created)).not.toContain('session-token-hash');
  });

  it('finds only unrevoked, unexpired sessions by their hash', async () => {
    const workspaces = createWorkspaceRepository(client);
    const user = await workspaces.createUser('member@example.test', 'Member', 'hash');
    const now = new Date('2026-08-26T12:00:00.000Z');
    const created = await repository.createSession(
      user.id,
      'valid-token-hash',
      new Date('2026-08-26T13:00:00.000Z'),
    );
    await repository.createSession(
      user.id,
      'expired-token-hash',
      new Date('2026-08-26T11:00:00.000Z'),
    );
    const revoked = await repository.createSession(
      user.id,
      'revoked-token-hash',
      new Date('2026-08-26T13:00:00.000Z'),
    );
    await repository.revokeSession(revoked.id, now);

    await expect(repository.findValidSession('valid-token-hash', now)).resolves.toMatchObject({
      id: created.id,
      userId: user.id,
      expiresAt: new Date('2026-08-26T13:00:00.000Z'),
    });
    await expect(repository.findValidSession('expired-token-hash', now)).resolves.toBeNull();
    await expect(repository.findValidSession('revoked-token-hash', now)).resolves.toBeNull();
  });

  it('does not find a valid session after its user is disabled', async () => {
    const workspaces = createWorkspaceRepository(client);
    const user = await workspaces.createUser('member@example.test', 'Member', 'hash');
    const now = new Date('2026-08-26T12:00:00.000Z');
    await repository.createSession(
      user.id,
      'disabled-user-token-hash',
      new Date('2026-08-26T13:00:00.000Z'),
    );

    await client.pool.query('UPDATE users SET disabled_at = $1 WHERE id = $2', [now, user.id]);

    await expect(repository.findValidSession('disabled-user-token-hash', now)).resolves.toBeNull();
  });

  it('touches and revokes only by session id while preserving the token hash boundary', async () => {
    const workspaces = createWorkspaceRepository(client);
    const user = await workspaces.createUser('member@example.test', 'Member', 'hash');
    const created = await repository.createSession(
      user.id,
      'private-token-hash',
      new Date('2026-09-01T00:00:00.000Z'),
    );
    const touchedAt = new Date('2026-08-26T12:30:00.000Z');
    await repository.touchSession(created.id, touchedAt);

    const touched = await repository.findValidSession(
      'private-token-hash',
      new Date('2026-08-26T12:31:00.000Z'),
    );
    expect(touched?.lastSeenAt).toEqual(touchedAt);

    await repository.revokeSession(created.id, new Date('2026-08-26T12:31:00.000Z'));
    await expect(repository.findValidSession('private-token-hash', touchedAt)).resolves.toBeNull();
  });
});
