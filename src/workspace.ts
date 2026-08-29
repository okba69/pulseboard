import { buildAuthUrl } from './auth';

export const WORKSPACE_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const INVITABLE_WORKSPACE_ROLES = ['admin', 'member', 'viewer'] as const;
export type WorkspaceInvitationRole = (typeof INVITABLE_WORKSPACE_ROLES)[number];

export const WORKSPACE_MEMBER_STATUSES = ['invited', 'active', 'revoked'] as const;
export type WorkspaceMemberStatus = (typeof WORKSPACE_MEMBER_STATUSES)[number];

export type WorkspaceMember = {
  userId: string;
  role: WorkspaceRole;
  status: WorkspaceMemberStatus;
  joinedAt: string | null;
  createdAt: string;
};

export type WorkspaceInvitationInput = {
  workspaceId: string;
  email: string;
  role: WorkspaceInvitationRole;
  expiresAt: string;
};

export type WorkspaceInvitationResult = {
  id: string;
  email: string;
  role: WorkspaceInvitationRole;
  expiresAt: string;
  delivery: 'not_configured';
};

type Fetcher = typeof fetch;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === 'string' && (WORKSPACE_ROLES as readonly string[]).includes(value);
}

function isWorkspaceInvitationRole(value: unknown): value is WorkspaceInvitationRole {
  return typeof value === 'string' && (INVITABLE_WORKSPACE_ROLES as readonly string[]).includes(value);
}

function isWorkspaceMemberStatus(value: unknown): value is WorkspaceMemberStatus {
  return typeof value === 'string' && (WORKSPACE_MEMBER_STATUSES as readonly string[]).includes(value);
}

export function getConfiguredWorkspaceId(value: string | undefined): string | null {
  const workspaceId = value?.trim();
  return workspaceId ? workspaceId : null;
}

export function parseWorkspaceMembers(value: unknown): WorkspaceMember[] | null {
  if (!Array.isArray(value)) return null;
  const members: WorkspaceMember[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isNonEmptyString(item.userId) || !isWorkspaceRole(item.role) ||
        !isWorkspaceMemberStatus(item.status) ||
        !(item.joinedAt === null || isNonEmptyString(item.joinedAt)) ||
        !isNonEmptyString(item.createdAt)) {
      return null;
    }
    members.push({
      userId: item.userId,
      role: item.role,
      status: item.status,
      joinedAt: item.joinedAt,
      createdAt: item.createdAt,
    });
  }
  return members;
}

export function parseInvitationResponse(value: unknown): WorkspaceInvitationResult | null {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.email) ||
      !isWorkspaceInvitationRole(value.role) || !isNonEmptyString(value.expiresAt) ||
      value.delivery !== 'not_configured') {
    return null;
  }
  return {
    id: value.id,
    email: value.email,
    role: value.role,
    expiresAt: value.expiresAt,
    delivery: 'not_configured',
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchWorkspaceMembers(
  workspaceId: string,
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<WorkspaceMember[]> {
  const url = buildAuthUrl(`/api/workspace/members?workspaceId=${encodeURIComponent(workspaceId)}`);
  const response = await fetcher(url, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) throw new Error('Workspace request failed');
  const members = parseWorkspaceMembers(await readJson(response));
  if (members === null) throw new Error('Workspace request failed');
  return members;
}

export async function createWorkspaceInvitation(
  input: WorkspaceInvitationInput,
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<WorkspaceInvitationResult> {
  if (!isWorkspaceInvitationRole(input.role)) throw new Error('Workspace request failed');
  const response = await fetcher(buildAuthUrl('/api/workspace/invitations'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  if (!response.ok) throw new Error('Workspace request failed');
  const invitation = parseInvitationResponse(await readJson(response));
  if (invitation === null) throw new Error('Workspace request failed');
  return invitation;
}
