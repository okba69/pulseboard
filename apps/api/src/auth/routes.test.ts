import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { OutgoingHttpHeaders } from 'node:http';
import {
  AuthenticationError,
  AuthenticationRateLimitError,
  type AuthService,
  type LoginContext,
  type LoginResult,
  type ResolvedSession,
} from './service';
import { buildApp } from '../app';

const rawToken = 'raw-token-sentinel';
const tokenHash = 'hash-sentinel';
const sessionDates = {
  createdAt: new Date('2026-08-26T10:00:00.000Z'),
  lastSeenAt: new Date('2026-08-26T10:05:00.000Z'),
  expiresAt: new Date('2026-09-25T10:00:00.000Z'),
};

function makeService(overrides: Partial<{
  login: AuthService['login'];
  logout: AuthService['logout'];
  resolveSession: AuthService['resolveSession'];
}> = {}): AuthService {
  return {
    login: overrides.login ?? (async () => ({
      token: rawToken,
      user: { id: 'user-1', email: 'member@example.test', displayName: 'Member' },
      session: { id: 'session-1', ...sessionDates },
    } satisfies LoginResult)),
    logout: overrides.logout ?? (async () => undefined),
    resolveSession: overrides.resolveSession ?? (async () => null),
    getMaxObservedPasswordChecks: () => 0,
  };
}

function setCookieHeader(response: { headers: OutgoingHttpHeaders }): string {
  const value = response.headers['set-cookie'];
  return Array.isArray(value) ? value[0] ?? '' : typeof value === 'string' ? value : '';
}

async function close(app: FastifyInstance): Promise<void> {
  await app.close();
}

describe('auth HTTP routes', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'development';
  });

  it('logs in, passes only request.ip to the service, and keeps the raw token out of JSON', async () => {
    const calls: Array<{ email: string; password: string; context?: LoginContext }> = [];
    const service = makeService({
      login: async (email, password, context) => {
        calls.push({ email, password, context });
        return {
          token: rawToken,
          user: { id: 'user-1', email, displayName: 'Member' },
          session: { id: 'session-1', ...sessionDates },
        };
      },
    });
    const app = buildApp({
      authService: service,
      environment: 'production',
      allowedOrigin: 'https://app.example.test',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      remoteAddress: '192.0.2.10',
      headers: {
        origin: 'https://app.example.test',
        'x-forwarded-for': '198.51.100.20',
      },
      payload: { email: 'member@example.test', password: 'correct-password' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      user: { id: 'user-1', email: 'member@example.test', displayName: 'Member' },
      session: {
        id: 'session-1',
        createdAt: sessionDates.createdAt.toISOString(),
        expiresAt: sessionDates.expiresAt.toISOString(),
      },
    });
    expect(response.body).not.toContain(rawToken);
    expect(response.body).not.toContain(tokenHash);
    expect(calls).toEqual([{
      email: 'member@example.test',
      password: 'correct-password',
      context: { ip: '192.0.2.10' },
    }]);

    const cookie = setCookieHeader(response);
    expect(cookie).toContain(`__Host-pulseboard_session=${rawToken}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toContain('Secure');
    await close(app);
  });

  it('projects login users to the public fields even when the service returns sensitive extras', async () => {
    const leakedUser = {
      id: 'user-1',
      email: 'member@example.test',
      displayName: 'Member',
      password_hash: 'sensitive-password-hash',
      token: 'sensitive-user-token',
      internalRole: 'admin',
    };
    const app = buildApp({
      environment: 'development',
      authService: makeService({
        login: async () => ({
          token: rawToken,
          user: leakedUser,
          session: { id: 'session-1', ...sessionDates },
        }),
      }),
    });

    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'member@example.test', password: 'correct-password' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user).toEqual({
      id: 'user-1',
      email: 'member@example.test',
      displayName: 'Member',
    });
    expect(response.body).not.toContain('sensitive-password-hash');
    expect(response.body).not.toContain('sensitive-user-token');
    expect(response.body).not.toContain('internalRole');
    await close(app);
  });

  it('rejects non-object, malformed, and unknown-field login bodies', async () => {
    const login = async () => {
      throw new Error('login must not be called');
    };
    const app = buildApp({ environment: 'development', authService: makeService({ login }) });
    const payloads: Array<string | Record<string, unknown>> = [
      'null',
      { email: '', password: 'secret' },
      { email: 'x'.repeat(321), password: 'secret' },
      { email: 'member@example.test', password: '' },
      { email: 'member@example.test', password: 'x'.repeat(257) },
      { email: 'member@example.test', password: 'secret', extra: true },
      '[]',
    ];

    for (const payload of payloads) {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        headers: { 'content-type': 'application/json' },
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
      });
    }

    const malformed = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{"email":',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toEqual({ code: 'VALIDATION_ERROR', message: 'Invalid request body' });
    await close(app);
  });

  it('maps authentication failures to a generic 401 and rate limits to 429', async () => {
    const authFailureApp = buildApp({
      environment: 'development',
      authService: makeService({ login: async () => { throw new AuthenticationError(); } }),
    });
    const authFailure = await authFailureApp.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'member@example.test', password: 'wrong-password' },
    });
    expect(authFailure.statusCode).toBe(401);
    expect(authFailure.json()).toEqual({
      code: 'AUTHENTICATION_FAILED',
      message: 'Invalid email or password',
    });
    await close(authFailureApp);

    const rateLimitApp = buildApp({
      environment: 'development',
      authService: makeService({ login: async () => { throw new AuthenticationRateLimitError(); } }),
    });
    const rateLimited = await rateLimitApp.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'member@example.test', password: 'wrong-password' },
    });
    expect(rateLimited.statusCode).toBe(429);
    expect(rateLimited.json()).toEqual({
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many authentication attempts',
    });
    expect(rateLimited.body).not.toContain(rawToken);
    expect(rateLimited.body).not.toContain(tokenHash);
    await close(rateLimitApp);
  });

  it('fails closed when production auth has no valid allowed origin', async () => {
    expect(() => buildApp({
      authService: makeService(),
      environment: 'production',
    })).toThrow('allowedOrigin is required in production');

    expect(() => buildApp({
      authService: makeService(),
      environment: 'production',
      allowedOrigin: 'not-an-origin',
    })).toThrow('allowedOrigin must be a valid HTTPS origin');

    expect(() => buildApp({
      authService: makeService(),
      environment: 'production',
      allowedOrigin: 'https://app.example.test/path',
    })).toThrow('allowedOrigin must be a valid HTTPS origin');
  });

  it('rejects custom cookie names for production auth', () => {
    expect(() => buildApp({
      authService: makeService(),
      environment: 'production',
      cookieName: 'custom_prod_session',
      allowedOrigin: 'https://app.example.test',
    })).toThrow('production requires cookieName __Host-pulseboard_session');
  });

  it('derives the environment from NODE_ENV and preserves a custom development cookie name', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const productionApp = buildApp({
        authService: makeService(),
        allowedOrigin: 'https://app.example.test',
      });
      const productionLogin = await productionApp.inject({
        method: 'POST',
        url: '/auth/login',
        headers: { origin: 'https://app.example.test' },
        payload: { email: 'member@example.test', password: 'secret' },
      });
      expect(productionLogin.statusCode).toBe(200);
      expect(setCookieHeader(productionLogin)).toContain('__Host-pulseboard_session=');
      expect(setCookieHeader(productionLogin)).toContain('Secure');
      await close(productionApp);

      process.env.NODE_ENV = 'development';
      const developmentApp = buildApp({
        authService: makeService(),
        cookieName: 'custom_dev_session',
      });
      const developmentLogin = await developmentApp.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: 'member@example.test', password: 'secret' },
      });
      expect(developmentLogin.statusCode).toBe(200);
      expect(setCookieHeader(developmentLogin)).toContain('custom_dev_session=');
      expect(setCookieHeader(developmentLogin)).not.toContain('Secure');
      await close(developmentApp);
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it('requires an exact configured Origin for login and logout, not Referer alone', async () => {
    const app = buildApp({
      environment: 'development',
      authService: makeService(),
      allowedOrigin: 'https://app.example.test',
    });
    const requests = [
      { headers: {} },
      { headers: { origin: 'https://evil.example.test' } },
      { headers: { referer: 'https://app.example.test/page' } },
    ];

    for (const request of requests) {
      const login = await app.inject({
        method: 'POST',
        url: '/auth/login',
        headers: request.headers,
        payload: { email: 'member@example.test', password: 'secret' },
      });
      expect(login.statusCode).toBe(403);
      expect(login.json()).toEqual({ code: 'ORIGIN_FORBIDDEN', message: 'Origin is not allowed' });

      const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers: request.headers });
      expect(logout.statusCode).toBe(403);
    }

    const allowed = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { origin: 'https://app.example.test' },
    });
    expect(allowed.statusCode).toBe(204);
    await close(app);
  });

  it('logs out with a parsed cookie and always clears it, including when absent or invalid', async () => {
    const calls: string[] = [];
    const app = buildApp({
      environment: 'production',
      allowedOrigin: 'https://app.example.test',
      authService: makeService({ logout: async (token) => { calls.push(token); } }),
    });

    const withCookie = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: {
        origin: 'https://app.example.test',
        cookie: `other=value; __Host-pulseboard_session=${rawToken}; another=1`,
      },
    });
    expect(withCookie.statusCode).toBe(204);
    expect(withCookie.body).toBe('');
    expect(calls).toEqual([rawToken]);
    expect(setCookieHeader(withCookie)).toContain('__Host-pulseboard_session=');
    expect(setCookieHeader(withCookie)).toContain('Max-Age=0');
    expect(setCookieHeader(withCookie)).toContain('Secure');

    const absent = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { origin: 'https://app.example.test' },
    });
    expect(absent.statusCode).toBe(204);
    expect(setCookieHeader(absent)).toContain('Max-Age=0');

    const invalid = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: {
        origin: 'https://app.example.test',
        cookie: '__Host-pulseboard_session=not-a-valid-token',
      },
    });
    expect(invalid.statusCode).toBe(204);
    expect(calls).toEqual([rawToken, 'not-a-valid-token']);
    await close(app);
  });

  it('rejects duplicate session cookies without choosing an attacker-controlled shadow', async () => {
    const logoutCalls: string[] = [];
    const resolveSession = async () => {
      throw new Error('resolveSession must not be called for duplicate cookies');
    };
    const app = buildApp({
      environment: 'development',
      authService: makeService({
        logout: async (token) => { logoutCalls.push(token); },
        resolveSession,
      }),
    });

    const duplicateCookie = 'pulseboard_session=attacker; other=value; pulseboard_session=legitimate';
    const logout = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { cookie: duplicateCookie },
    });
    expect(logout.statusCode).toBe(204);
    expect(logout.body).toBe('');
    expect(logoutCalls).toEqual([]);
    expect(setCookieHeader(logout)).toContain('pulseboard_session=');
    expect(setCookieHeader(logout)).toContain('Max-Age=0');

    const session = await app.inject({
      method: 'GET',
      url: '/auth/session',
      headers: { cookie: duplicateCookie },
    });
    expect(session.statusCode).toBe(401);
    expect(session.json()).toEqual({ code: 'SESSION_INVALID', message: 'Invalid session' });
    await close(app);
  });

  it('resolves a valid session and returns a stable 401 without leaking cookie material otherwise', async () => {
    const resolved: ResolvedSession = { userId: 'user-1', id: 'session-1', ...sessionDates };
    const app = buildApp({
      environment: 'development',
      authService: makeService({ resolveSession: async (token) => token === rawToken ? resolved : null }),
    });

    const valid = await app.inject({
      method: 'GET',
      url: '/auth/session',
      headers: { cookie: `pulseboard_session=${rawToken}; unrelated=${tokenHash}` },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({
      userId: 'user-1',
      sessionId: 'session-1',
      createdAt: sessionDates.createdAt.toISOString(),
      lastSeenAt: sessionDates.lastSeenAt.toISOString(),
      expiresAt: sessionDates.expiresAt.toISOString(),
    });
    expect(valid.body).not.toContain(rawToken);
    expect(valid.body).not.toContain(tokenHash);

    const invalid = await app.inject({
      method: 'GET',
      url: '/auth/session',
      headers: { cookie: 'pulseboard_session=invalid-token' },
    });
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json()).toEqual({ code: 'SESSION_INVALID', message: 'Invalid session' });
    expect(invalid.body).not.toContain('invalid-token');
    await close(app);
  });

  it('sets no-store cache headers on auth responses and no body on 204', async () => {
    const app = buildApp({ environment: 'development', authService: makeService() });
    const responses = await Promise.all([
      app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'member@example.test', password: 'secret' } }),
      app.inject({ method: 'POST', url: '/auth/logout' }),
      app.inject({ method: 'GET', url: '/auth/session' }),
    ]);

    for (const response of responses) {
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers.pragma).toBe('no-cache');
    }
    expect(responses[1]?.statusCode).toBe(204);
    expect(responses[1]?.body).toBe('');
    await close(app);
  });

  it('enforces the configured maximum login body size', async () => {
    const app = buildApp({ environment: 'development', authService: makeService(), maxBodyBytes: 64 });
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'member@example.test', password: 'x'.repeat(100) },
    });
    expect(response.statusCode).toBe(413);
    await close(app);
  });
});
