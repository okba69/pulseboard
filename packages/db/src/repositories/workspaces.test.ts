import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { newDb, DataType, type IMemoryDb } from 'pg-mem';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type DbClient } from '../client';
import {
  createWorkspaceRepository,
  type WorkspaceRepository,
} from './workspaces';

const migrationSql = readFileSync(
  new URL('../../migrations/0001_initial_schema.sql', import.meta.url),
  'utf8',
);

let db: IMemoryDb;
let pool: Pool;
let client: DbClient;
let repository: WorkspaceRepository;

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
  repository = createWorkspaceRepository(client);
}

describe('workspace-scoped PostgreSQL repositories', () => {
  beforeEach(async () => {
    await applyMigration();
  });

  afterEach(async () => {
    await client.close();
  });

  it('creates and reads a workspace by slug', async () => {
    const created = await repository.createWorkspace('acme', 'Acme Workspace');
    const found = await repository.getWorkspaceBySlug('acme');

    expect(found).toEqual(created);
    expect(found).toMatchObject({ slug: 'acme', name: 'Acme Workspace' });
    expect(found).not.toHaveProperty('password_hash');
    expect(found).not.toHaveProperty('token_hash');
  });

  it('creates a user without returning its password hash', async () => {
    const user = await repository.createUser(
      'member@example.test',
      'Member',
      'scrypt-password-hash',
    );

    expect(user).toMatchObject({
      email: 'member@example.test',
      displayName: 'Member',
      authProvider: 'local',
    });
    expect(user).not.toHaveProperty('password_hash');
    expect(user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(user)).not.toContain('scrypt-password-hash');
  });

  it('normalizes user email on write and rejects blank email', async () => {
    const user = await repository.createUser(
      '  Member@EXAMPLE.TEST  ',
      'Member',
      'scrypt-password-hash',
    );

    expect(user.email).toBe('member@example.test');
    await expect(repository.createUser('   ', 'Blank', 'scrypt-password-hash')).rejects.toThrow(
      'Email must be a non-empty string',
    );
  });

  it('creates and reads an active membership', async () => {
    const workspace = await repository.createWorkspace('client', 'Client');
    const user = await repository.createUser(
      'member@example.test',
      'Member',
      'scrypt-password-hash',
    );

    const created = await repository.addMembership(
      workspace.id,
      user.id,
      'member',
      'active',
      null,
    );
    const found = await repository.getMembership(workspace.id, user.id);

    expect(found).toEqual(created);
    expect(found).toMatchObject({
      workspaceId: workspace.id,
      userId: user.id,
      role: 'member',
      status: 'active',
      invitedBy: null,
    });
    expect(found).not.toHaveProperty('password_hash');
    expect(found).not.toHaveProperty('token_hash');
  });

  it('returns null for a membership that does not exist in the requested workspace', async () => {
    const workspace = await repository.createWorkspace('client', 'Client');
    const user = await repository.createUser(
      'member@example.test',
      'Member',
      'scrypt-password-hash',
    );

    await expect(repository.getMembership(workspace.id, user.id)).resolves.toBeNull();
  });

  it('rejects a duplicate workspace slug', async () => {
    await repository.createWorkspace('duplicate', 'First');

    await expect(repository.createWorkspace('duplicate', 'Second')).rejects.toThrow();
  });

  it('rejects an invalid membership role', async () => {
    const workspace = await repository.createWorkspace('client', 'Client');
    const user = await repository.createUser(
      'member@example.test',
      'Member',
      'scrypt-password-hash',
    );

    await expect(
      repository.addMembership(workspace.id, user.id, 'superadmin' as never, 'active', null),
    ).rejects.toThrow();
  });

  it('rejects a membership invited by a user from another workspace', async () => {
    const clientWorkspace = await repository.createWorkspace('client', 'Client');
    const internalWorkspace = await repository.createWorkspace('internal', 'Internal');
    const inviter = await repository.createUser(
      'inviter@example.test',
      'Inviter',
      'scrypt-inviter-hash',
    );
    const invitee = await repository.createUser(
      'invitee@example.test',
      'Invitee',
      'scrypt-invitee-hash',
    );

    await repository.addMembership(internalWorkspace.id, inviter.id, 'admin', 'active', null);

    await expect(
      repository.addMembership(
        clientWorkspace.id,
        invitee.id,
        'member',
        'invited',
        inviter.id,
      ),
    ).rejects.toThrow();
  });
});
