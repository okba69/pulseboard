import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('React app smoke test', () => {
  it('exports the application component from its component module', () => {
    expect(App).toBeTypeOf('function');
  });
});
