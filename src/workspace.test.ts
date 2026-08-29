import { describe, expect, it, vi } from 'vitest';
import {
  createWorkspaceInvitation,
  getConfiguredWorkspaceId,
  parseInvitationResponse,
  parseWorkspaceMembers,
  fetchWorkspaceMembers,
} from './workspace';

describe('private workspace client contract', () => {
  it('only enables a configured non-empty workspace id', () => {
    expect(getConfiguredWorkspaceId(undefined)).toBeNull();
    expect(getConfiguredWorkspaceId('   ')).toBeNull();
    expect(getConfiguredWorkspaceId(' workspace-1 ')).toBe('workspace-1');
  });

  it('parses only public member metadata and rejects malformed responses', () => {
    expect(parseWorkspaceMembers([
      {
        userId: 'user-1',
        role: 'owner',
        status: 'active',
        joinedAt: '2026-08-20T10:00:00.000Z',
        createdAt: '2026-08-20T09:00:00.000Z',
        email: 'private@example.test',
      },
    ])).toEqual([{
      userId: 'user-1',
      role: 'owner',
      status: 'active',
      joinedAt: '2026-08-20T10:00:00.000Z',
      createdAt: '2026-08-20T09:00:00.000Z',
    }]);
    expect(parseWorkspaceMembers({ members: [] })).toBeNull();
  });

  it('fetches members with the workspace query and session credentials', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));

    await expect(fetchWorkspaceMembers('workspace-1', fetcher)).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledWith('/api/workspace/members?workspaceId=workspace-1', expect.objectContaining({
      credentials: 'include',
      headers: { Accept: 'application/json' },
    }));
  });

  it('posts an invitation without exposing token material and preserves not_configured delivery', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      id: 'invitation-1',
      email: 'invitee@example.test',
      role: 'member',
      expiresAt: '2026-09-01T10:00:00.000Z',
      delivery: 'not_configured',
      token: 'must-not-be-exposed',
      tokenHash: 'must-not-be-exposed',
    }), { status: 201 }));

    await expect(createWorkspaceInvitation({
      workspaceId: 'workspace-1',
      email: 'invitee@example.test',
      role: 'member',
      expiresAt: '2026-09-01T10:00:00.000Z',
    }, fetcher)).resolves.toEqual({
      id: 'invitation-1',
      email: 'invitee@example.test',
      role: 'member',
      expiresAt: '2026-09-01T10:00:00.000Z',
      delivery: 'not_configured',
    });
    expect(fetcher).toHaveBeenCalledWith('/api/workspace/invitations', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        workspaceId: 'workspace-1',
        email: 'invitee@example.test',
        role: 'member',
        expiresAt: '2026-09-01T10:00:00.000Z',
      }),
    }));
  });

  it('rejects non-success responses and malformed invitation responses', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 503 }));
    await expect(fetchWorkspaceMembers('workspace-1', fetcher)).rejects.toThrow('Workspace request failed');
    expect(parseInvitationResponse({ id: 'invitation-1', delivery: 'not_configured' })).toBeNull();
  });

  it('rejects owner roles in invitation responses', () => {
    expect(parseInvitationResponse({
      id: 'invitation-owner',
      email: 'owner@example.test',
      role: 'owner',
      expiresAt: '2026-09-01T10:00:00.000Z',
      delivery: 'not_configured',
    })).toBeNull();
  });

  it('does not allow owner roles as invitation input', async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(createWorkspaceInvitation({
      workspaceId: 'workspace-1',
      email: 'owner@example.test',
      // @ts-expect-error owner is not an invitable role
      role: 'owner',
      expiresAt: '2026-09-01T10:00:00.000Z',
    }, fetcher)).rejects.toThrow('Workspace request failed');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
