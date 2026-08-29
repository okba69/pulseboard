import type { DbClient } from '../client';
import {
  MEMBERSHIP_ROLES,
  type Membership,
  type MembershipRole,
} from './workspaces';

export interface InvitationMetadata {
  id: string;
  workspaceId: string;
  email: string;
  role: MembershipRole;
  expiresAt: Date;
  acceptedAt: Date | null;
  invitedBy: string;
  createdAt: Date;
}

export interface InvitationRepository {
  createInvitation(
    workspaceId: string,
    email: string,
    role: MembershipRole,
    invitedBy: string,
    tokenHash: string,
    expiresAt: Date,
    now?: Date,
  ): Promise<InvitationMetadata>;
  findInvitationForAcceptance(tokenHash: string, now: Date): Promise<InvitationMetadata | null>;
  acceptInvitation(id: string, acceptedAt: Date): Promise<InvitationMetadata | null>;
  listWorkspaceMembers(workspaceId: string): Promise<Membership[]>;
}

type InvitationRow = {
  id: string;
  workspace_id: string;
  email: string;
  role: MembershipRole;
  expires_at: Date | string;
  accepted_at: Date | string | null;
  invited_by: string;
  created_at: Date | string;
};

type MembershipRow = {
  workspace_id: string;
  user_id: string;
  role: MembershipRole;
  status: Membership['status'];
  invited_by: string | null;
  joined_at: Date | string | null;
  created_at: Date | string;
  revoked_at: Date | string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function asDate(value: Date | string): Date {
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

function asNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : asDate(value);
}

function normalizeEmail(email: string): string {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalized.length === 0 || normalized.length > 320 || !EMAIL_PATTERN.test(normalized)) {
    throw new Error('Invalid invitation email');
  }
  return normalized;
}

function isMembershipRole(role: string): role is MembershipRole {
  return (MEMBERSHIP_ROLES as readonly string[]).includes(role);
}

function validateRole(role: MembershipRole): void {
  if (typeof role !== 'string' || !isMembershipRole(role)) {
    throw new Error('Invalid invitation role');
  }
}

function validateDate(value: Date, name: string): Date {
  const result = new Date(value?.getTime?.() ?? NaN);
  if (!Number.isFinite(result.getTime())) {
    throw new Error(`${name} must be a valid date`);
  }
  return result;
}

function mapInvitation(row: InvitationRow): InvitationMetadata {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: row.role,
    expiresAt: asDate(row.expires_at),
    acceptedAt: asNullableDate(row.accepted_at),
    invitedBy: row.invited_by,
    createdAt: asDate(row.created_at),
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

export function createInvitationRepository(client: DbClient): InvitationRepository {
  return {
    async createInvitation(workspaceId, email, role, invitedBy, tokenHash, expiresAt, now = new Date()) {
      const normalizedEmail = normalizeEmail(email);
      validateRole(role);
      if (typeof tokenHash !== 'string' || tokenHash.length === 0) {
        throw new Error('Invitation token hash is required');
      }
      const createdAt = validateDate(now, 'now');
      const expiration = validateDate(expiresAt, 'expiresAt');
      if (expiration <= createdAt) {
        throw new Error('Invitation must expire in the future');
      }

      const result = await client.pool.query<InvitationRow>(
        `
          INSERT INTO workspace_invitations
            (workspace_id, email, token_hash, role, expires_at, invited_by, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id, workspace_id, email, role, expires_at, accepted_at,
                    invited_by, created_at
        `,
        [workspaceId, normalizedEmail, tokenHash, role, expiration, invitedBy, createdAt],
      );

      return mapInvitation(result.rows[0]);
    },

    async findInvitationForAcceptance(tokenHash, now) {
      const at = validateDate(now, 'now');
      const result = await client.pool.query<InvitationRow>(
        `
          SELECT id, workspace_id, email, role, expires_at, accepted_at,
                 invited_by, created_at
          FROM workspace_invitations
          WHERE token_hash = $1
            AND accepted_at IS NULL
            AND expires_at > $2
          LIMIT 1
        `,
        [tokenHash, at],
      );

      return result.rows[0] === undefined ? null : mapInvitation(result.rows[0]);
    },

    async acceptInvitation(id, acceptedAt) {
      const at = validateDate(acceptedAt, 'acceptedAt');
      const result = await client.pool.query<InvitationRow>(
        `
          UPDATE workspace_invitations
          SET accepted_at = $2
          WHERE id = $1 AND accepted_at IS NULL
          RETURNING id, workspace_id, email, role, expires_at, accepted_at,
                    invited_by, created_at
        `,
        [id, at],
      );

      return result.rows[0] === undefined ? null : mapInvitation(result.rows[0]);
    },

    async listWorkspaceMembers(workspaceId) {
      const result = await client.pool.query<MembershipRow>(
        `
          SELECT workspace_id, user_id, role, status, invited_by,
                 joined_at, created_at, revoked_at
          FROM memberships
          WHERE workspace_id = $1
          ORDER BY created_at ASC, user_id ASC
        `,
        [workspaceId],
      );

      return result.rows.map(mapMembership);
    },
  };
}
