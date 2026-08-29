import { describe, expect, it } from 'vitest';
import {
  AUTH_ERROR_MESSAGE,
  DEMO_ACCOUNT,
  authenticateDemo,
  buildAuthUrl,
  parseLoginResponse,
  parseSessionResponse,
} from './auth';

describe('auth client contract', () => {
  it('builds relative auth URLs when no API base is configured', () => {
    expect(buildAuthUrl('/auth/session')).toBe('/auth/session');
  });

  it('builds auth URLs from the configured API base without a duplicate slash', () => {
    expect(buildAuthUrl('/auth/login', 'https://api.example.test/')).toBe('https://api.example.test/auth/login');
  });

  it('keeps only public user data from a successful login response', () => {
    expect(parseLoginResponse({
      user: { id: 'user-1', email: 'pilot@example.test', displayName: 'Pilote' },
      session: { id: 'session-1', expiresAt: '2099-01-01T00:00:00.000Z' },
      token: 'must-not-be-exposed',
    })).toEqual({
      user: { id: 'user-1', email: 'pilot@example.test', displayName: 'Pilote' },
      session: { id: 'session-1', expiresAt: '2099-01-01T00:00:00.000Z' },
    });
  });

  it('accepts a recognized session without inventing a private user profile', () => {
    expect(parseSessionResponse({
      userId: 'user-1',
      sessionId: 'session-1',
      expiresAt: '2099-01-01T00:00:00.000Z',
    })).toEqual({
      userId: 'user-1',
      sessionId: 'session-1',
      expiresAt: '2099-01-01T00:00:00.000Z',
    });
  });

  it('returns a generic client-safe message for auth failures', () => {
    expect(AUTH_ERROR_MESSAGE).not.toContain('token');
    expect(AUTH_ERROR_MESSAGE).not.toContain('password');
  });

  it('authenticates only the explicit local demo account', () => {
    expect(authenticateDemo(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password)).toEqual({
      user: DEMO_ACCOUNT.user,
      session: expect.objectContaining({
        id: 'demo-session',
        expiresAt: expect.any(String),
      }),
    });
    expect(authenticateDemo('other@example.test', DEMO_ACCOUNT.password)).toBeNull();
    expect(authenticateDemo(DEMO_ACCOUNT.email, 'wrong-password')).toBeNull();
  });
});
