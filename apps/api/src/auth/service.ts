import { hashSessionToken, generateSessionToken } from '../../../../packages/domain/src/auth/sessions';
import { verifyPassword as defaultVerifyPassword, MAX_PASSWORD_LENGTH } from '../../../../packages/domain/src/auth/passwords';
import type {
  AuthRepository,
  SessionMetadata,
  ValidSession,
} from '../../../../packages/db/src/repositories/auth';

export const AUTHENTICATION_ERROR_MESSAGE = 'Invalid email or password';

export class AuthenticationError extends Error {
  readonly code = 'AUTHENTICATION_FAILED';

  constructor() {
    super(AUTHENTICATION_ERROR_MESSAGE);
    this.name = 'AuthenticationError';
  }
}

export class AuthenticationRateLimitError extends Error {
  readonly code = 'AUTH_RATE_LIMITED';

  constructor() {
    super('Too many authentication attempts');
    this.name = 'AuthenticationRateLimitError';
  }
}

export interface LoginContext {
  ip?: string;
}

export interface PublicAuthUser {
  id: string;
  email: string;
  displayName: string;
}

export interface LoginResult {
  token: string;
  user: PublicAuthUser;
  session: SessionMetadata;
}

export type ResolvedSession = ValidSession;

export interface AuthService {
  login(email: string, password: string, context?: LoginContext): Promise<LoginResult>;
  logout(token: string, at?: Date): Promise<void>;
  resolveSession(token: string, at?: Date): Promise<ResolvedSession | null>;
  getMaxObservedPasswordChecks(): number;
}

export interface LoginRateLimitOptions {
  windowMs?: number;
  maxFailures?: number;
  cooldownMs?: number;
  maxTrackedKeys?: number;
}

export interface AuthServiceOptions {
  repository: AuthRepository;
  now?: () => Date;
  sessionTtlMs?: number;
  maxConcurrentPasswordChecks?: number;
  maxPendingPasswordChecks?: number;
  verifyPassword?: (password: string, encodedHash: string) => Promise<boolean>;
  rateLimit?: LoginRateLimitOptions;
}

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_CONCURRENT_PASSWORD_CHECKS = 4;
const DEFAULT_RATE_LIMIT: Required<LoginRateLimitOptions> = {
  windowMs: 60_000,
  maxFailures: 5,
  cooldownMs: 60_000,
  maxTrackedKeys: 10_000,
};
const DEFAULT_MAX_PENDING_PASSWORD_CHECKS = 32;
const HARD_MAX_CONCURRENT_PASSWORD_CHECKS = 4;

type Clock = () => number;

type FailureState = {
  windowStartedAt: number;
  failures: number;
  blockedUntil: number;
};

function normalizeEmail(email: string): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function toTimestamp(value: Date): number {
  const timestamp = value.getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

class LoginRateLimiter {
  private readonly states = new Map<string, FailureState>();
  private readonly options: Required<LoginRateLimitOptions>;

  constructor(options: LoginRateLimitOptions = {}) {
    this.options = { ...DEFAULT_RATE_LIMIT, ...options };
    for (const [name, value] of Object.entries(this.options)) {
      if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error(`${name} must be a positive integer`);
      }
    }
  }

  reserveAttempt(keys: readonly string[], now: number): boolean {
    if (keys.some((key) => this.isBlockedKey(key, now))) {
      return false;
    }

    for (const key of keys) {
      const previous = this.states.get(key);
      const state = previous === undefined || now - previous.windowStartedAt >= this.options.windowMs
        ? { windowStartedAt: now, failures: 0, blockedUntil: 0 }
        : previous;
      state.failures += 1;
      if (state.failures >= this.options.maxFailures) {
        state.blockedUntil = now + this.options.cooldownMs;
      }
      this.setState(key, state);
    }
    return true;
  }

  private isBlockedKey(key: string, now: number): boolean {
    const state = this.states.get(key);
    if (state === undefined) {
      return false;
    }
    if (state.blockedUntil > now) {
      return true;
    }
    if (now - state.windowStartedAt >= this.options.windowMs) {
      this.states.delete(key);
    }
    return false;
  }

  private setState(key: string, state: FailureState): void {
    if (!this.states.has(key)) {
      while (this.states.size >= this.options.maxTrackedKeys) {
        const oldest = this.states.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.states.delete(oldest);
      }
    }
    this.states.set(key, state);
  }

  clear(keys: readonly string[]): void {
    for (const key of keys) {
      this.states.delete(key);
    }
  }
}

class Semaphore {
  private active = 0;
  private maximumObserved = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly limit: number,
    private readonly maxPending: number,
  ) {}

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      if (this.waiters.length >= this.maxPending) {
        throw new AuthenticationRateLimitError();
      }
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }

    this.active += 1;
    this.maximumObserved = Math.max(this.maximumObserved, this.active);
    try {
      return await operation();
    } finally {
      this.active -= 1;
      this.waiters.shift()?.();
    }
  }

  getMaxObserved(): number {
    return this.maximumObserved;
  }
}

function authKeys(email: string, context: LoginContext | undefined): string[] {
  const ip = context?.ip?.trim() || 'unknown';
  return [`email:${email}`, `ip:${ip}`];
}

function safeDate(now: Date): Date {
  return new Date(now.getTime());
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const clock: Clock = () => toTimestamp(options.now?.() ?? new Date());
  const sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const configuredMaxConcurrent = options.maxConcurrentPasswordChecks ?? DEFAULT_MAX_CONCURRENT_PASSWORD_CHECKS;
  const maxConcurrent = Math.min(configuredMaxConcurrent, HARD_MAX_CONCURRENT_PASSWORD_CHECKS);
  const maxPending = options.maxPendingPasswordChecks ?? DEFAULT_MAX_PENDING_PASSWORD_CHECKS;
  if (!Number.isSafeInteger(configuredMaxConcurrent) || configuredMaxConcurrent < 1) {
    throw new Error('maxConcurrentPasswordChecks must be a positive integer');
  }
  if (!Number.isSafeInteger(maxPending) || maxPending < 0) {
    throw new Error('maxPendingPasswordChecks must be a non-negative integer');
  }
  if (!Number.isSafeInteger(sessionTtlMs) || sessionTtlMs < 1) {
    throw new Error('sessionTtlMs must be a positive integer');
  }

  const verifier = options.verifyPassword ?? defaultVerifyPassword;
  const semaphore = new Semaphore(maxConcurrent, maxPending);
  const rateLimiter = new LoginRateLimiter(options.rateLimit);

  async function login(
    email: string,
    password: string,
    context?: LoginContext,
  ): Promise<LoginResult> {
    const normalizedEmail = normalizeEmail(email);
    const keys = authKeys(normalizedEmail, context);
    const nowTimestamp = clock();
    if (!rateLimiter.reserveAttempt(keys, nowTimestamp)) {
      throw new AuthenticationRateLimitError();
    }

    let valid = false;
    try {
      if (
        typeof password === 'string' &&
        password.length <= MAX_PASSWORD_LENGTH
      ) {
        const user = await options.repository.findUserForLogin(normalizedEmail);
        if (
          user !== null &&
          user.disabled_at === null &&
          user.auth_provider === 'local' &&
          user.password_hash !== null
        ) {
          valid = await semaphore.run(() => verifier(password, user.password_hash as string));
          if (valid) {
            const token = generateSessionToken();
            const tokenHash = hashSessionToken(token);
            const expiresAt = new Date(nowTimestamp + sessionTtlMs);
            const session = await options.repository.createSession(user.id, tokenHash, expiresAt);
            rateLimiter.clear(keys);
            return {
              token,
              user: { id: user.id, email: user.email, displayName: user.display_name },
              session,
            };
          }
        }
      }
    } catch (error) {
      if (error instanceof AuthenticationRateLimitError) {
        throw error;
      }
      // All authentication failures intentionally collapse to one client-safe error.
    }

    throw new AuthenticationError();
  }

  async function resolveSession(token: string, at?: Date): Promise<ResolvedSession | null> {
    let tokenHash: string;
    try {
      tokenHash = hashSessionToken(token);
    } catch {
      return null;
    }

    const now = safeDate(at ?? new Date(clock()));
    const session = await options.repository.findValidSession(tokenHash, now);
    if (session === null) {
      return null;
    }

    // Never move last_seen_at backwards or touch at/after expiry. The repository
    // repeats the expiry/revocation predicates as a second safety boundary.
    if (now >= session.lastSeenAt && now >= session.createdAt && now < session.expiresAt) {
      await options.repository.touchSession(session.id, now);
      return { ...session, lastSeenAt: now };
    }
    return session;
  }

  async function logout(token: string, at?: Date): Promise<void> {
    let tokenHash: string;
    try {
      tokenHash = hashSessionToken(token);
    } catch {
      return;
    }
    const now = safeDate(at ?? new Date(clock()));
    const session = await options.repository.findValidSession(tokenHash, now);
    if (session !== null) {
      await options.repository.revokeSession(session.id, now);
    }
  }

  return {
    login,
    logout,
    resolveSession,
    getMaxObservedPasswordChecks: () => semaphore.getMaxObserved(),
  };
}
