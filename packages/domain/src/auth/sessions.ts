import { createHash, randomBytes } from 'node:crypto';

export const SESSION_TOKEN_BYTES = 32;
export const DEFAULT_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_AGE_KEYS = ['SESSION_MAX_AGE_SECONDS', 'SESSION_COOKIE_MAX_AGE_SECONDS', 'SESSION_MAX_AGE'];

type Environment = string | Readonly<Record<string, string | undefined>>;

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: '/';
  maxAge: number;
}

/** Generate 256 bits of opaque, URL/cookie-safe entropy. */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

/**
 * Hash a session token before persistence or lookup.
 * The strict shape check keeps arbitrary cookie values out of the hash path.
 */
export function hashSessionToken(token: string): string {
  if (typeof token !== 'string' || !SESSION_TOKEN_PATTERN.test(token)) {
    throw new Error('Invalid session token');
  }

  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function configuredMaxAge(env: Environment, explicitMaxAgeSeconds?: number): number {
  if (explicitMaxAgeSeconds !== undefined) {
    return Number.isSafeInteger(explicitMaxAgeSeconds) && explicitMaxAgeSeconds > 0
      ? explicitMaxAgeSeconds
      : DEFAULT_SESSION_MAX_AGE_SECONDS;
  }

  if (typeof env === 'string') {
    return DEFAULT_SESSION_MAX_AGE_SECONDS;
  }

  const configured = MAX_AGE_KEYS
    .map((key) => env[key])
    .find((value) => value !== undefined && /^\d+$/.test(value));
  if (configured === undefined) {
    return DEFAULT_SESSION_MAX_AGE_SECONDS;
  }

  const seconds = Number(configured);
  return Number.isSafeInteger(seconds) && seconds > 0
    ? seconds
    : DEFAULT_SESSION_MAX_AGE_SECONDS;
}

/** Cookie attributes for the future HTTP boundary; this function sends nothing. */
export function sessionCookieOptions(
  env: Environment = process.env,
  explicitMaxAgeSeconds?: number,
): SessionCookieOptions {
  const nodeEnv = typeof env === 'string' ? env : env.NODE_ENV;
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv?.trim().toLowerCase() === 'production',
    path: '/',
    maxAge: configuredMaxAge(env, explicitMaxAgeSeconds),
  };
}
