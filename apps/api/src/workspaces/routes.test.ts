import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app';
import type { AuthService, ResolvedSession } from '../auth/service';
import type { InvitationMetadata, InvitationRepository } from '../../../../packages/db/src/repositories/invitations';
import type { Membership, WorkspaceRepository } from '../../../../packages/db/src/repositories/workspaces';

const userId = 'user-1';
const workspaceId = 'workspace-1';
const otherWorkspaceId = 'workspace-2';
const session = {
  userId,
  id: 'session-1',
  createdAt: new Date('2026-08-26T09:00:00.000Z'),
  lastSeenAt: new Date('2026-08-26T09:30:00.000Z'),
  expiresAt: new Date('2026-09-25T09:00:00.000Z'),
} satisfies ResolvedSession;
const expiresAt = '2026-09-01T10:00:00.000Z';

function membership(
  role: Membership['role'],
  status: Membership['status'] = 'active',
  requestedWorkspaceId = workspaceId,
): Membership {
  return {
    workspaceId: requestedWorkspaceId,
    userId,
    role,
    status,
    invitedBy: null,
    joinedAt: new Date('2026-08-20T10:00:00.000Z'),
    createdAt: new Date('2026-08-20T09:00:00.000Z'),
    revokedAt: null,
  };
}

function authService(resolveSession: AuthService['resolveSession'] = async () => session): AuthService {
  return {
    login: async () => { throw new Error('not used'); },
    logout: async () => undefined,
    resolveSession,
    getMaxObservedPasswordChecks: () => 0,
  };
}

function workspaceRepository(getMembership: WorkspaceRepository['getMembership']): WorkspaceRepository {
  return {
    createWorkspace: async () => { throw new Error('not used'); },
    getWorkspaceBySlug: async () => null,
    createUser: async () => { throw new Error('not used'); },
    addMembership: async () => { throw new Error('not used'); },
    getMembership,
  };
}

function invitationRepository(overrides: Partial<InvitationRepository> = {}): InvitationRepository {
  return {
    createInvitation: async (requestedWorkspaceId, email, role, invitedBy, _tokenHash, requestedExpiresAt, now) => ({
      id: 'invitation-1',
      workspaceId: requestedWorkspaceId,
      email,
      role,
      expiresAt: requestedExpiresAt,
      acceptedAt: null,
      invitedBy,
      createdAt: now ?? new Date(),
    }),
    findInvitationForAcceptance: async () => null,
    acceptInvitation: async () => null,
    listWorkspaceMembers: async () => [],
    ...overrides,
  };
}

function appWith(
  overrides: {
    auth?: AuthService;
    workspaces?: WorkspaceRepository;
    invitations?: InvitationRepository;
    environment?: 'development' | 'production';
    allowedOrigin?: string;
  } = {},
): FastifyInstance {
  return buildApp({
    authService: overrides.auth ?? authService(),
    workspaceRepository: overrides.workspaces ?? workspaceRepository(async () => membership('owner')),
    invitationRepository: overrides.invitations ?? invitationRepository(),
    environment: overrides.environment ?? 'development',
    allowedOrigin: overrides.allowedOrigin,
  });
}

async function close(app: FastifyInstance): Promise<void> {
  await app.close();
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

describe('private workspace HTTP routes', () => {
  it('returns a stable 401 without a valid session and refuses duplicate cookies', async () => {
    let resolveCalls = 0;
    const app = appWith({
      auth: authService(async () => {
        resolveCalls += 1;
        return session;
      }),
    });

    const absent = await app.inject({ method: 'GET', url: `/api/workspace/members?workspaceId=${workspaceId}` });
    const duplicate = await app.inject({
      method: 'GET',
      url: `/api/workspace/members?workspaceId=${workspaceId}`,
      headers: { cookie: 'pulseboard_session=one; pulseboard_session=two' },
    });

    expect(absent.statusCode).toBe(401);
    expect(duplicate.statusCode).toBe(401);
    expect(resolveCalls).toBe(0);
    expect(absent.headers['cache-control']).toBe('no-store');
    expect(absent.headers.pragma).toBe('no-cache');
    await close(app);
  });

  it('refuses a viewer from listing another workspace', async () => {
    const app = appWith({
      workspaces: workspaceRepository(async (requestedWorkspaceId) =>
        requestedWorkspaceId === workspaceId ? membership('viewer') : null,
      ),
    });

    const response = await app.inject({
      method: 'GET',
      url: `/api/workspace/members?workspaceId=${otherWorkspaceId}`,
      headers: { cookie: 'pulseboard_session=valid' },
    });

    expect(response.statusCode).toBe(403);
    await close(app);
  });

  it('projects members to public fields for an active member', async () => {
    const app = appWith({
      invitations: invitationRepository({
        listWorkspaceMembers: async () => [
          membership('owner'),
          { ...membership('viewer'), userId: 'user-2' },
        ],
      }),
    });

    const response = await app.inject({
      method: 'GET',
      url: `/api/workspace/members?workspaceId=${workspaceId}`,
      headers: { cookie: 'pulseboard_session=valid' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        userId,
        role: 'owner',
        status: 'active',
        joinedAt: '2026-08-20T10:00:00.000Z',
        createdAt: '2026-08-20T09:00:00.000Z',
      },
      {
        userId: 'user-2',
        role: 'viewer',
        status: 'active',
        joinedAt: '2026-08-20T10:00:00.000Z',
        createdAt: '2026-08-20T09:00:00.000Z',
      },
    ]);
    expect(response.body).not.toContain('email');
    await close(app);
  });

  it('refuses a viewer from inviting and lets an owner invite without returning a token', async () => {
    let storedHash: string | undefined;
    const invitations = invitationRepository({
      createInvitation: async (requestedWorkspaceId, email, role, invitedBy, hash, requestedExpiresAt) => {
        storedHash = hash;
        return {
          id: 'invitation-1', workspaceId: requestedWorkspaceId, email, role,
          expiresAt: requestedExpiresAt, acceptedAt: null, invitedBy,
          createdAt: new Date('2026-08-26T10:00:00.000Z'),
        };
      },
    });
    const viewerApp = appWith({
      workspaces: workspaceRepository(async () => membership('viewer')),
      invitations,
    });
    const viewerResponse = await viewerApp.inject({
      method: 'POST', url: '/api/workspace/invitations',
      headers: { cookie: 'pulseboard_session=valid' },
      payload: { workspaceId, email: 'invitee@example.test', role: 'member', expiresAt },
    });
    expect(viewerResponse.statusCode).toBe(403);
    await close(viewerApp);

    const ownerApp = appWith({ invitations });
    const ownerResponse = await ownerApp.inject({
      method: 'POST', url: '/api/workspace/invitations',
      headers: { cookie: 'pulseboard_session=valid' },
      payload: { workspaceId, email: ' Invitee@EXAMPLE.test ', role: 'member', expiresAt },
    });
    expect(ownerResponse.statusCode).toBe(201);
    expect(ownerResponse.json()).toEqual({
      id: 'invitation-1', email: 'invitee@example.test', role: 'member', expiresAt,
      delivery: 'not_configured',
    });
    expect(ownerResponse.body).not.toContain(storedHash ?? 'hash');
    expect(ownerResponse.body).not.toMatch(/[A-Za-z0-9_-]{40,}/);
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    await close(ownerApp);
  });

  it('rejects invalid invitation fields before calling the repository', async () => {
    let calls = 0;
    const app = appWith({
      invitations: invitationRepository({
        createInvitation: async (...args) => {
          calls += 1;
          return invitationRepository().createInvitation(...args);
        },
      }),
    });
    const cases = [
      { email: 'not-an-email', role: 'member', expiresAt },
      { email: 'valid@example.test', role: 'superadmin', expiresAt },
      { email: 'valid@example.test', role: 'member', expiresAt: 'yesterday' },
      { email: 'valid@example.test', role: 'member', expiresAt: '2020-01-01T00:00:00.000Z' },
    ];

    for (const value of cases) {
      const response = await app.inject({
        method: 'POST', url: '/api/workspace/invitations',
        headers: { cookie: 'pulseboard_session=valid' },
        payload: { workspaceId, ...value },
      });
      expect(response.statusCode).toBe(400);
    }
    expect(calls).toBe(0);
    await close(app);
  });

  it('accepts a valid invitation atomically and never leaks token or hash', async () => {
    const rawToken = 'opaque-token-value-1234567890';
    const metadata: InvitationMetadata = {
      id: 'invitation-1', workspaceId, email: 'invitee@example.test', role: 'member',
      expiresAt: new Date(expiresAt), acceptedAt: null, invitedBy: userId,
      createdAt: new Date('2026-08-26T09:00:00.000Z'),
    };
    let accepted = false;
    const app = appWith({
      invitations: invitationRepository({
        findInvitationForAcceptance: async (hash) => hash === tokenHash(rawToken) && !accepted ? metadata : null,
        acceptInvitation: async () => {
          if (accepted) return null;
          accepted = true;
          return { ...metadata, acceptedAt: new Date('2026-08-26T10:00:00.000Z') };
        },
      }),
    });

    const response = await app.inject({
      method: 'POST', url: '/api/workspace/invitations/accept',
      headers: { cookie: 'pulseboard_session=valid' },
      payload: { token: rawToken },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: 'invitation-1', workspaceId, email: 'invitee@example.test', role: 'member',
      expiresAt, acceptedAt: '2026-08-26T10:00:00.000Z', invitedBy: userId,
      createdAt: '2026-08-26T09:00:00.000Z',
    });
    expect(response.body).not.toContain(rawToken);
    expect(response.body).not.toContain(tokenHash(rawToken));
    await close(app);
  });

  it('returns the same generic response for invalid, expired, and already accepted tokens', async () => {
    const app = appWith({});
    for (const token of ['invalid-token', 'expired-token', 'accepted-token']) {
      const response = await app.inject({
        method: 'POST', url: '/api/workspace/invitations/accept',
        headers: { cookie: 'pulseboard_session=valid' },
        payload: { token },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ code: 'INVITATION_INVALID', message: 'Invalid invitation' });
      expect(response.body).not.toContain(token);
    }
    await close(app);
  });

  it('requires the exact Origin, and production requires an HTTPS allowed origin', async () => {
    expect(() => appWith({ environment: 'production' })).toThrow('allowedOrigin is required in production');
    expect(() => appWith({ environment: 'production', allowedOrigin: 'http://app.example.test' }))
      .toThrow('allowedOrigin must be a valid HTTPS origin');

    const app = appWith({ environment: 'production', allowedOrigin: 'https://app.example.test' });
    const missing = await app.inject({
      method: 'POST', url: '/api/workspace/invitations',
      headers: { cookie: '__Host-pulseboard_session=valid' },
      payload: { workspaceId, email: 'invitee@example.test', role: 'member', expiresAt },
    });
    const wrong = await app.inject({
      method: 'POST', url: '/api/workspace/invitations',
      headers: { origin: 'https://evil.example.test', cookie: '__Host-pulseboard_session=valid' },
      payload: { workspaceId, email: 'invitee@example.test', role: 'member', expiresAt },
    });
    expect(missing.statusCode).toBe(403);
    expect(wrong.statusCode).toBe(403);
    await close(app);
  });
});
