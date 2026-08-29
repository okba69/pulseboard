import type { DbClient } from '../client';

export const MEMBERSHIP_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const MEMBERSHIP_STATUSES = ['invited', 'active', 'revoked'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  settings: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  authProvider: 'local' | 'oidc';
  authSubject: string | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  disabledAt: Date | null;
}

export interface Membership {
  workspaceId: string;
  userId: string;
  role: MembershipRole;
  status: MembershipStatus;
  invitedBy: string | null;
  joinedAt: Date | null;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface WorkspaceRepository {
  createWorkspace(slug: string, name: string): Promise<Workspace>;
  getWorkspaceBySlug(slug: string): Promise<Workspace | null>;
  createUser(email: string, displayName: string, passwordHash: string): Promise<User>;
  addMembership(
    workspaceId: string,
    userId: string,
    role: MembershipRole,
    status: MembershipStatus,
    invitedBy: string | null,
  ): Promise<Membership>;
  getMembership(workspaceId: string, userId: string): Promise<Membership | null>;
}

type WorkspaceRow = {
  id: string;
  slug: string;
  name: string;
  settings: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
  archived_at: Date | string | null;
};

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  auth_provider: 'local' | 'oidc';
  auth_subject: string | null;
  created_at: Date | string;
  last_login_at: Date | string | null;
  disabled_at: Date | string | null;
};

type MembershipRow = {
  workspace_id: string;
  user_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  invited_by: string | null;
  joined_at: Date | string | null;
  created_at: Date | string;
  revoked_at: Date | string | null;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function asNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : asDate(value);
}

function mapWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    settings: row.settings,
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
    archivedAt: asNullableDate(row.archived_at),
  };
}

function normalizeUserEmail(email: string): string {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalized.length === 0) {
    throw new Error('Email must be a non-empty string');
  }
  return normalized;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    authProvider: row.auth_provider,
    authSubject: row.auth_subject,
    createdAt: asDate(row.created_at),
    lastLoginAt: asNullableDate(row.last_login_at),
    disabledAt: asNullableDate(row.disabled_at),
  };
}

function mapMembership(row: MembershipRow): Membership {
  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    invitedBy: row.invited_by,
    joinedAt: asNullableDate(row.joined_at),
    createdAt: asDate(row.created_at),
    revokedAt: asNullableDate(row.revoked_at),
  };
}

export function createWorkspaceRepository(client: DbClient): WorkspaceRepository {
  return {
    async createWorkspace(slug, name): Promise<Workspace> {
      const result = await client.pool.query<WorkspaceRow>(
        `
          INSERT INTO workspaces (slug, name)
          VALUES ($1, $2)
          RETURNING id, slug, name, settings, created_at, updated_at, archived_at
        `,
        [slug, name],
      );

      return mapWorkspace(result.rows[0]);
    },

    async getWorkspaceBySlug(slug): Promise<Workspace | null> {
      const result = await client.pool.query<WorkspaceRow>(
        `
          SELECT id, slug, name, settings, created_at, updated_at, archived_at
          FROM workspaces
          WHERE slug = $1
          LIMIT 1
        `,
        [slug],
      );

      return result.rows[0] === undefined ? null : mapWorkspace(result.rows[0]);
    },

    async createUser(email, displayName, passwordHash): Promise<User> {
      const normalizedEmail = normalizeUserEmail(email);
      const result = await client.pool.query<UserRow>(
        `
          INSERT INTO users (email, display_name, password_hash)
          VALUES ($1, $2, $3)
          RETURNING id, email, display_name, auth_provider, auth_subject,
                    created_at, last_login_at, disabled_at
        `,
        [normalizedEmail, displayName, passwordHash],
      );

      return mapUser(result.rows[0]);
    },

    async addMembership(
      workspaceId,
      userId,
      role,
      status,
      invitedBy,
    ): Promise<Membership> {
      const result = await client.pool.query<MembershipRow>(
        `
          INSERT INTO memberships (workspace_id, user_id, role, status, invited_by, joined_at)
          VALUES ($1, $2, $3, $4, $5,
                  CASE WHEN $4 = 'active' THEN CURRENT_TIMESTAMP ELSE NULL END)
          RETURNING workspace_id, user_id, role, status, invited_by,
                    joined_at, created_at, revoked_at
        `,
        [workspaceId, userId, role, status, invitedBy],
      );

      return mapMembership(result.rows[0]);
    },

    async getMembership(workspaceId, userId): Promise<Membership | null> {
      const result = await client.pool.query<MembershipRow>(
        `
          SELECT workspace_id, user_id, role, status, invited_by,
                 joined_at, created_at, revoked_at
          FROM memberships
          WHERE workspace_id = $1 AND user_id = $2
          LIMIT 1
        `,
        [workspaceId, userId],
      );

      return result.rows[0] === undefined ? null : mapMembership(result.rows[0]);
    },
  };
}
