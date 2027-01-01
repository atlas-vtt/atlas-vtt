import type { App } from 'obsidian';

type Listener = (ids: ReadonlySet<string>) => void;
const listeners = new WeakMap<App, Listener>();

export function onTokensDeleted(app: App, listener: Listener): () => void {
  listeners.set(app, listener);
  return () => {
    if (listeners.get(app) === listener) listeners.delete(app);
  };
}

export function tokensDeleted(app: App, ids: readonly string[]): void {
  if (ids.length > 0) listeners.get(app)?.(new Set(ids));
}
