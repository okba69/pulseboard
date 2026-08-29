import { describe, expect, it } from 'vitest';
import type { HealthLiveResponse, HealthReadyResponse } from '../../../packages/contracts/src/health';
import type { AuthService } from './auth/service';
import { buildApp } from './app';

const authService = {
  login: async () => {
    throw new Error('login is not expected in this test');
  },
  logout: async () => undefined,
  resolveSession: async () => null,
  getMaxObservedPasswordChecks: () => 0,
} satisfies AuthService;

describe('health checks', () => {
  it('returns exact-origin credentialed CORS headers and handles allowed preflight', async () => {
    const app = buildApp({ allowedOrigin: 'http://localhost:5173' });

    const response = await app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers.vary).toBe('Origin');

    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.body).toBe('');
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    expect(preflight.headers.vary).toBe('Origin');
    await app.close();
  });

  it('does not grant CORS access to a different origin or invent one when unset', async () => {
    const configured = buildApp({ allowedOrigin: 'http://localhost:5173' });
    const disallowed = await configured.inject({
      method: 'GET',
      url: '/health/live',
      headers: { origin: 'https://evil.example.test' },
    });
    expect(disallowed.statusCode).toBe(200);
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    expect(disallowed.headers['access-control-allow-credentials']).toBeUndefined();
    expect(disallowed.headers.vary).toBe('Origin');

    const disallowedPreflight = await configured.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: { origin: 'https://evil.example.test', 'access-control-request-method': 'POST' },
    });
    expect(disallowedPreflight.statusCode).toBe(204);
    expect(disallowedPreflight.headers['access-control-allow-origin']).toBeUndefined();
    await configured.close();

    const development = buildApp();
    const withoutConfiguration = await development.inject({
      method: 'GET',
      url: '/health/live',
      headers: { origin: 'https://app.example.test' },
    });
    expect(withoutConfiguration.headers['access-control-allow-origin']).toBeUndefined();
    expect(withoutConfiguration.headers['access-control-allow-credentials']).toBeUndefined();
    expect(withoutConfiguration.headers.vary).toBeUndefined();
    await development.close();
  });

  it('rejects a development auth override when NODE_ENV is production', () => {
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = ' Production ';
      expect(() => buildApp({
        authService,
        environment: 'development',
      })).toThrow('environment development conflicts with NODE_ENV production');
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it('does not register auth routes without an explicitly injected auth service', async () => {
    const app = buildApp();

    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: {
      email: 'member@example.test',
      password: 'secret',
    } });
    const logout = await app.inject({ method: 'POST', url: '/auth/logout' });
    const session = await app.inject({ method: 'GET', url: '/auth/session' });

    expect(login.statusCode).toBe(404);
    expect(logout.statusCode).toBe(404);
    expect(session.statusCode).toBe(404);
    await app.close();
  });

  it('GET /health/live returns an ok status', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/health/live' });

    const body: HealthLiveResponse = response.json();

    expect(response.statusCode).toBe(200);
    expect(body).toEqual({ status: 'ok' });
    await app.close();
  });

  it('GET /health/ready returns a ready status', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/health/ready' });

    const body: HealthReadyResponse = response.json();

    expect(response.statusCode).toBe(200);
    expect(body).toEqual({ status: 'ready' });
    await app.close();
  });
});
