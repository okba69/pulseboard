import { createRoot, type Root } from 'react-dom/client';

export type RootStore<T> = { root?: T };

export function reuseRoot<T>(store: RootStore<T>, create: () => T): T {
  if (store.root === undefined) store.root = create();
  return store.root;
}

export function getPersistentRoot(element: HTMLElement): Root {
  const globalStore = globalThis as typeof globalThis & {
    __pulseboardRootStore?: RootStore<Root>;
  };
  globalStore.__pulseboardRootStore ??= {};
  return reuseRoot(globalStore.__pulseboardRootStore, () => createRoot(element));
}
