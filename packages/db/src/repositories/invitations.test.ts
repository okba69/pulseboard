import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { newDb, DataType, type IMemoryDb } from 'pg-mem';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type DbClient } from '../client';
import {
  createInvitationRepository,
  type InvitationRepository,
} from './invitations';
import { createWorkspaceRepository, type WorkspaceRepository } from './workspaces';

const migrationSql = readFileSync(
  new URL('../../migrations/0001_initial_schema.sql', import.meta.url),
  'utf8',
);
const now = new Date('2026-08-26T10:00:00.000Z');
const expiresAt = new Date('2026-09-01T10:00:00.000Z');

let db: IMemoryDb;
let client: DbClient;
let repository: InvitationRepository;
let workspaces: WorkspaceRepository;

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
  const pool: Pool = new adapter.Pool();
  await pool.query(migrationSql);
  client = createDbClient(pool);
  repository = createInvitationRepository(client);
  workspaces = createWorkspaceRepository(client);
}

async function fixtures(): Promise<{ workspaceId: string; inviterId: string }> {
  const workspace = await workspaces.createWorkspace('client', 'Client');
  const inviter = await workspaces.createUser('Admin@Example.test', 'Admin', 'hash');
  await workspaces.addMembership(workspace.id, inviter.id, 'owner', 'active', null);
  return { workspaceId: workspace.id, inviterId: inviter.id };
}

describe('workspace invitation repository', () => {
  beforeEach(async () => applyMigration());
  afterEach(async () => client.close());

  it('normalizes email, stores only the supplied hash, and returns metadata without it', async () => {
    const { workspaceId, inviterId } = await fixtures();
    const invitation = await repository.createInvitation(
      workspaceId,
      '  Invitee@EXAMPLE.test ',
      'member',
      inviterId,
      'opaque-token-hash',
      expiresAt,
      now,
    );

    expect(invitation).toMatchObject({
      workspaceId,
      email: 'invitee@example.test',
      role: 'member',
      expiresAt,
      invitedBy: inviterId,
      acceptedAt: null,
      createdAt: now,
    });
    expect(invitation).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(invitation)).not.toContain('opaque-token-hash');
  });

  it('rejects malformed email, unstable role, and non-future expiration', async () => {
    const { workspaceId, inviterId } = await fixtures();
    await expect(repository.createInvitation(
      workspaceId,
      'not-an-email',
      'member',
      inviterId,
      'hash-1',
      expiresAt,
      now,
    )).rejects.toThrow();
    await expect(repository.createInvitation(
      workspaceId,
      'invitee@example.test',
      'superadmin' as never,
      inviterId,
      'hash-2',
      expiresAt,
      now,
    )).rejects.toThrow();
    await expect(repository.createInvitation(
      workspaceId,
      'invitee@example.test',
      'member',
      inviterId,
      'hash-3',
      now,
      now,
    )).rejects.toThrow();
  });

  it('finds only a pending, unexpired invitation and atomically accepts it once', async () => {
    const { workspaceId, inviterId } = await fixtures();
    const invitation = await repository.createInvitation(
      workspaceId,
      'invitee@example.test',
      'viewer',
      inviterId,
      'valid-hash',
      expiresAt,
      now,
    );

    const found = await repository.findInvitationForAcceptance('valid-hash', now);
    expect(found).toEqual(invitation);
    expect(found).not.toHaveProperty('tokenHash');

    const acceptedAt = new Date('2026-08-26T10:05:00.000Z');
    await expect(repository.acceptInvitation(invitation.id, acceptedAt)).resolves.toMatchObject({
      id: invitation.id,
      acceptedAt,
    });
    await expect(repository.acceptInvitation(invitation.id, acceptedAt)).resolves.toBeNull();
    await expect(repository.findInvitationForAcceptance('valid-hash', acceptedAt)).resolves.toBeNull();
  });

  it('does not find expired invitations', async () => {
    const { workspaceId, inviterId } = await fixtures();
    await repository.createInvitation(
      workspaceId,
      'expired@example.test',
      'member',
      inviterId,
      'expired-hash',
      expiresAt,
      now,
    );

    await expect(repository.findInvitationForAcceptance('expired-hash', expiresAt)).resolves.toBeNull();
  });

  it('lists memberships only for the requested workspace and exposes no secrets', async () => {
    const first = await workspaces.createWorkspace('first', 'First');
    const second = await workspaces.createWorkspace('second', 'Second');
    const user = await workspaces.createUser('member@example.test', 'Member', 'password-hash');
    await workspaces.addMembership(first.id, user.id, 'viewer', 'active', null);
    await workspaces.addMembership(second.id, user.id, 'admin', 'active', null);

    const members = await repository.listWorkspaceMembers(first.id);
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ workspaceId: first.id, userId: user.id, role: 'viewer' });
    expect(members[0]).not.toHaveProperty('email');
    expect(JSON.stringify(members)).not.toContain('password-hash');
    expect(members.some((member) => member.workspaceId === second.id)).toBe(false);
  });
});
