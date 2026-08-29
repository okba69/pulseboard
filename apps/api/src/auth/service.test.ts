import { describe, expect, it } from 'vitest';
import type {
  AuthRepository,
  AuthUserForLogin,
  SessionMetadata,
  ValidSession,
} from '../../../../packages/db/src/repositories/auth';
import { createAuthService } from './service';

const passwordHash = 'scrypt$v1$fixture$hash';
const baseUser: AuthUserForLogin = {
  id: 'user-1',
  email: 'member@example.test',
  display_name: 'Member',
  password_hash: passwordHash,
  auth_provider: 'local',
  disabled_at: null,
};

function makeRepository(user: AuthUserForLogin | null = baseUser): AuthRepository & {
  created: Array<{ userId: string; tokenHash: string; expiresAt: Date }>;
  sessions: Map<string, ValidSession>;
  revoked: Array<{ id: string; at: Date }>;
  touches: Array<{ id: string; at: Date }>;
} {
  let sequence = 0;
  const sessions = new Map<string, ValidSession>();
  const repository: AuthRepository & {
    created: Array<{ userId: string; tokenHash: string; expiresAt: Date }>;
    sessions: Map<string, ValidSession>;
    revoked: Array<{ id: string; at: Date }>;
    touches: Array<{ id: string; at: Date }>;
  } = {
    created: [],
    sessions,
    revoked: [],
    touches: [],
    async findUserForLogin() {
      return user;
    },
    async createSession(userId, tokenHash, expiresAt): Promise<SessionMetadata> {
      const metadata: SessionMetadata = {
        id: `session-${++sequence}`,
        createdAt: new Date('2026-08-26T10:00:00.000Z'),
        lastSeenAt: new Date('2026-08-26T10:00:00.000Z'),
        expiresAt,
      };
      this.created.push({ userId, tokenHash, expiresAt });
      sessions.set(tokenHash, { userId, ...metadata });
      return metadata;
    },
    async findValidSession(tokenHash, now) {
      const session = sessions.get(tokenHash);
      if (!session || session.expiresAt <= now || this.revoked.some(({ id }) => id === session.id)) {
        return null;
      }
      return session;
    },
    async touchSession(id, now) {
      this.touches.push({ id, at: now });
      for (const session of sessions.values()) {
        if (session.id === id) {
          session.lastSeenAt = now;
        }
      }
    },
    async revokeSession(id, now) {
      this.revoked.push({ id, at: now });
    },
  };
  return repository;
}

describe('local authentication service', () => {
  it('normalizes email, verifies the password, and returns the raw token only at the boundary', async () => {
    const repository = makeRepository();
    const verified: string[] = [];
    const service = createAuthService({
      repository,
      now: () => new Date('2026-08-26T10:00:00.000Z'),
      verifyPassword: async (password, hash) => {
        verified.push(`${password}:${hash}`);
        return password === 'correct-password';
      },
    });

    const result = await service.login('  MEMBER@EXAMPLE.TEST ', 'correct-password', {
      ip: '192.0.2.10',
    });

    expect(result.user).toEqual({ id: 'user-1', email: baseUser.email, displayName: 'Member' });
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.session.id).toBe('session-1');
    expect(result).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(result)).not.toContain(repository.created[0].tokenHash);
    expect(verified).toEqual([`correct-password:${passwordHash}`]);
    expect(repository.created[0]).toMatchObject({ userId: 'user-1' });
    expect(repository.created[0].tokenHash).not.toBe(result.token);
  });

  it('uses the same generic authentication error for unknown, disabled, non-local, and wrong credentials', async () => {
    const cases: Array<AuthUserForLogin | null> = [
      null,
      { ...baseUser, disabled_at: new Date('2026-01-01T00:00:00.000Z') },
      { ...baseUser, auth_provider: 'oidc', password_hash: null },
      baseUser,
    ];
    const errors: unknown[] = [];

    for (const user of cases) {
      const service = createAuthService({
        repository: makeRepository(user),
        verifyPassword: async () => false,
      });
      try {
        await service.login('member@example.test', 'wrong-password');
      } catch (error) {
        errors.push(error);
      }
    }

    expect(errors).toHaveLength(cases.length);
    expect(errors.map((error) => ({
      name: (error as Error).name,
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    }))).toEqual(Array.from({ length: cases.length }, () => ({
      name: 'AuthenticationError',
      message: 'Invalid email or password',
      code: 'AUTHENTICATION_FAILED',
    })));
  });

  it('rejects oversized passwords before invoking the password verifier', async () => {
    let verificationCount = 0;
    const service = createAuthService({
      repository: makeRepository(),
      verifyPassword: async () => {
        verificationCount += 1;
        return true;
      },
    });

    await expect(service.login('member@example.test', 'x'.repeat(257))).rejects.toMatchObject({
      code: 'AUTHENTICATION_FAILED',
      message: 'Invalid email or password',
    });
    expect(verificationCount).toBe(0);
  });

  it('resolves, touches within the session lifetime, and revokes a session', async () => {
    const now = new Date('2026-08-26T10:00:00.000Z');
    const repository = makeRepository();
    const service = createAuthService({
      repository,
      now: () => now,
      sessionTtlMs: 60_000,
      verifyPassword: async () => true,
    });
    const login = await service.login('member@example.test', 'correct-password');

    const resolved = await service.resolveSession(login.token, new Date('2026-08-26T10:00:30.000Z'));
    expect(resolved).toMatchObject({ userId: 'user-1', id: login.session.id });
    expect(repository.touches).toEqual([
      { id: login.session.id, at: new Date('2026-08-26T10:00:30.000Z') },
    ]);

    await service.logout(login.token, new Date('2026-08-26T10:00:31.000Z'));
    expect(repository.revoked).toEqual([
      { id: login.session.id, at: new Date('2026-08-26T10:00:31.000Z') },
    ]);
    await expect(service.resolveSession(login.token, new Date('2026-08-26T10:00:32.000Z')))
      .resolves.toBeNull();
  });

  it('does not touch a session with a backwards clock or beyond its expiry', async () => {
    const repository = makeRepository();
    const service = createAuthService({
      repository,
      sessionTtlMs: 1_000,
      verifyPassword: async () => true,
    });
    const login = await service.login('member@example.test', 'correct-password');
    repository.touches.length = 0;

    await service.resolveSession(login.token, new Date('2026-08-26T09:59:00.000Z'));
    await service.resolveSession(login.token, new Date(login.session.expiresAt.getTime() + 1));

    expect(repository.touches).toEqual([]);
  });

  it('limits failed attempts per email and IP in a local-process window', async () => {
    let now = 1_000;
    const repository = makeRepository();
    const service = createAuthService({
      repository,
      now: () => new Date(now),
      verifyPassword: async () => false,
      rateLimit: { windowMs: 60_000, maxFailures: 5, cooldownMs: 60_000 },
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(service.login('member@example.test', 'wrong-password', { ip: '198.51.100.1' }))
        .rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
    }
    await expect(service.login('member@example.test', 'wrong-password', { ip: '198.51.100.1' }))
      .rejects.toMatchObject({ code: 'AUTH_RATE_LIMITED' });

    now += 60_001;
    await expect(service.login('member@example.test', 'wrong-password', { ip: '198.51.100.1' }))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
  });

  it('atomically reserves the failure budget before concurrent password checks', async () => {
    const service = createAuthService({
      repository: makeRepository(),
      verifyPassword: async () => false,
    });

    const codes = await Promise.all(
      Array.from({ length: 20 }, () =>
        service.login('member@example.test', 'wrong-password', { ip: '198.51.100.20' })
          .then(() => 'UNEXPECTED_SUCCESS', (error: { code?: string }) => error.code),
      ),
    );

    expect(codes.filter((code) => code === 'AUTHENTICATION_FAILED')).toHaveLength(5);
    expect(codes.filter((code) => code === 'AUTH_RATE_LIMITED')).toHaveLength(15);
  });

  it('caps configured concurrent password checks at four', async () => {
    let active = 0;
    let maximum = 0;
    const service = createAuthService({
      repository: makeRepository(),
      maxConcurrentPasswordChecks: 5,
      verifyPassword: async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        return true;
      },
    });

    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        service.login(`member-${index}@example.test`, 'correct-password', {
          ip: `203.0.113.${index + 1}`,
        }),
      ),
    );

    expect(maximum).toBe(4);
    expect(service.getMaxObservedPasswordChecks()).toBe(4);
  });

  it('rejects password checks beyond the bounded pending queue', async () => {
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstReady = new Promise<void>((resolve) => { firstStarted = resolve; });
    const firstRelease = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const service = createAuthService({
      repository: makeRepository(),
      maxConcurrentPasswordChecks: 1,
      maxPendingPasswordChecks: 1,
      verifyPassword: async () => {
        firstStarted();
        await firstRelease;
        return true;
      },
    });

    const first = service.login('first@example.test', 'correct-password');
    await firstReady;
    const second = service.login('second@example.test', 'correct-password');
    const third = service.login('third@example.test', 'correct-password');

    await expect(third).rejects.toMatchObject({ code: 'AUTH_RATE_LIMITED' });
    releaseFirst();
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
  });

  it('evicts the oldest rate-limit keys at the configured bound', async () => {
    const service = createAuthService({
      repository: makeRepository(),
      verifyPassword: async () => false,
      rateLimit: { maxFailures: 1, cooldownMs: 60_000, maxTrackedKeys: 4 },
    });

    for (const index of [1, 2, 3]) {
      await expect(service.login(`member-${index}@example.test`, 'wrong-password', {
        ip: `198.51.100.${index}`,
      })).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
    }

    await expect(service.login('member-1@example.test', 'wrong-password', {
      ip: '198.51.100.1',
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_FAILED' });
  });

  it('bounds concurrent password checks', async () => {
    let active = 0;
    let maximum = 0;
    const repository = makeRepository();
    const service = createAuthService({
      repository,
      maxConcurrentPasswordChecks: 2,
      verifyPassword: async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        return true;
      },
    });

    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        service.login(`member-${index}@example.test`, 'correct-password', {
          ip: `203.0.113.${index + 1}`,
        }),
      ),
    );

    expect(maximum).toBe(2);
    expect(service.getMaxObservedPasswordChecks()).toBe(2);
  });
});
