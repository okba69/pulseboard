import { describe, expect, it } from 'vitest';
import {
  generateSessionToken,
  hashSessionToken,
  sessionCookieOptions,
} from './sessions';

describe('server session primitives', () => {
  it('generates an opaque cookie-safe token and stores only its digest', () => {
    const token = generateSessionToken();
    const digest = hashSessionToken(token);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(token);
    expect(JSON.stringify({ token, digest })).toContain(token);
    expect(digest).not.toBe(token);
  });

  it('generates different tokens and hashes deterministically', () => {
    const first = generateSessionToken();
    const second = generateSessionToken();

    expect(first).not.toBe(second);
    expect(hashSessionToken(first)).toBe(hashSessionToken(first));
    expect(hashSessionToken(first)).not.toBe(hashSessionToken(second));
  });

  it('rejects tokens that are not valid cookie-safe opaque values', () => {
    expect(() => hashSessionToken('not cookie safe!')).toThrow('Invalid session token');
    expect(() => hashSessionToken('')).toThrow('Invalid session token');
  });

  it('returns secure cookie options only in production with a configurable max age', () => {
    expect(sessionCookieOptions({ NODE_ENV: 'development' })).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: 2_592_000,
    });

    expect(sessionCookieOptions({ NODE_ENV: 'production', SESSION_MAX_AGE_SECONDS: '3600' })).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      maxAge: 3600,
    });
  });

  it('falls back to a safe max age for invalid configuration', () => {
    expect(sessionCookieOptions({ NODE_ENV: 'production', SESSION_MAX_AGE_SECONDS: '-1' }).maxAge)
      .toBe(2_592_000);
    expect(sessionCookieOptions('production', 7200).maxAge).toBe(7200);
  });
});
