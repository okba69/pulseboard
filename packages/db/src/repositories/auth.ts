import type { DbClient } from '../client';

export interface AuthUserForLogin {
  id: string;
  email: string;
  display_name: string;
  password_hash: string | null;
  auth_provider: 'local' | 'oidc';
  disabled_at: Date | null;
}

export interface SessionMetadata {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

export interface ValidSession extends SessionMetadata {
  userId: string;
}

export interface AuthRepository {
  /** Internal auth-only projection. Never return this object from an HTTP boundary. */
  findUserForLogin(email: string): Promise<AuthUserForLogin | null>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<SessionMetadata>;
  findValidSession(tokenHash: string, now: Date): Promise<ValidSession | null>;
  touchSession(id: string, now: Date): Promise<void>;
  revokeSession(id: string, now: Date): Promise<void>;
}

type AuthUserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash: string | null;
  auth_provider: 'local' | 'oidc';
  disabled_at: Date | string | null;
};

type SessionRow = {
  id: string;
  user_id: string;
  created_at: Date | string;
  last_seen_at: Date | string;
  expires_at: Date | string;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

function asNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : asDate(value);
}

function mapLoginUser(row: AuthUserRow): AuthUserForLogin {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    password_hash: row.password_hash,
    auth_provider: row.auth_provider,
    disabled_at: asNullableDate(row.disabled_at),
  };
}

function mapSession(row: SessionRow): ValidSession {
  return {
    id: row.id,
    userId: row.user_id,
    createdAt: asDate(row.created_at),
    lastSeenAt: asDate(row.last_seen_at),
    expiresAt: asDate(row.expires_at),
  };
}

export function createAuthRepository(client: DbClient): AuthRepository {
  return {
    async findUserForLogin(email): Promise<AuthUserForLogin | null> {
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const result = await client.pool.query<AuthUserRow>(
        `
          SELECT id, email, display_name, password_hash, auth_provider, disabled_at
          FROM users
          WHERE lower(trim(email)) = $1
          LIMIT 1
        `,
        [normalizedEmail],
      );
      return result.rows[0] === undefined ? null : mapLoginUser(result.rows[0]);
    },

    async createSession(userId, tokenHash, expiresAt): Promise<SessionMetadata> {
      const result = await client.pool.query<SessionRow>(
        `
          INSERT INTO sessions (user_id, token_hash, expires_at)
          VALUES ($1, $2, $3)
          RETURNING id, user_id, created_at, last_seen_at, expires_at
        `,
        [userId, tokenHash, expiresAt],
      );
      const session = mapSession(result.rows[0]);
      return {
        id: session.id,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
      };
    },

    async findValidSession(tokenHash, now): Promise<ValidSession | null> {
      const result = await client.pool.query<SessionRow>(
        `
          SELECT sessions.id, sessions.user_id, sessions.created_at, sessions.last_seen_at, sessions.expires_at
          FROM sessions
          INNER JOIN users ON users.id = sessions.user_id
          WHERE token_hash = $1
            AND users.disabled_at IS NULL
            AND sessions.revoked_at IS NULL
            AND sessions.expires_at > $2
          LIMIT 1
        `,
        [tokenHash, now],
      );
      return result.rows[0] === undefined ? null : mapSession(result.rows[0]);
    },

    async touchSession(id, now): Promise<void> {
      await client.pool.query(
        `
          UPDATE sessions
          SET last_seen_at = $2
          WHERE id = $1
            AND revoked_at IS NULL
            AND expires_at > $2
        `,
        [id, now],
      );
    },

    async revokeSession(id, now): Promise<void> {
      await client.pool.query(
        `
          UPDATE sessions
          SET revoked_at = $2
          WHERE id = $1 AND revoked_at IS NULL
        `,
        [id, now],
      );
    },
  };
}
