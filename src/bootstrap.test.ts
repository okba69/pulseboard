import { describe, expect, it, vi } from 'vitest';
import { reuseRoot } from './bootstrap';

describe('React bootstrap', () => {
  it('reuses the existing root during a Vite module reload', () => {
    const createRoot = vi.fn(() => ({ id: 'root' }));
    const roots: { root?: { id: string } } = {};

    const first = reuseRoot(roots, createRoot);
    const second = reuseRoot(roots, createRoot);

    expect(second).toBe(first);
    expect(createRoot).toHaveBeenCalledTimes(1);
  });
});
