import { describe, expect, it } from 'vitest';
import { shouldRenderPrivateWorkspace } from './private-workspace-visibility';

describe('private workspace rendering', () => {
  it('does not render while authentication is loading', () => {
    expect(shouldRenderPrivateWorkspace('loading', 'workspace-1')).toBe(false);
  });

  it('renders in explicit local mode or authenticated mode with a workspace', () => {
    expect(shouldRenderPrivateWorkspace('local', null)).toBe(true);
    expect(shouldRenderPrivateWorkspace('authenticated', 'workspace-1')).toBe(true);
  });

  it('does not render for an authenticated session without a workspace', () => {
    expect(shouldRenderPrivateWorkspace('authenticated', null)).toBe(false);
  });
});