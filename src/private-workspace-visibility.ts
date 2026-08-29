export type PrivateWorkspaceAuthStatus = 'loading' | 'local' | 'authenticated';

export function shouldRenderPrivateWorkspace(
  status: PrivateWorkspaceAuthStatus,
  workspaceId: string | null,
): boolean {
  return status === 'local' || (status === 'authenticated' && workspaceId !== null);
}
