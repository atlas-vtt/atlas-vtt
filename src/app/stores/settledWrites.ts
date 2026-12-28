import type { StateCreator, StoreMutatorIdentifier } from 'zustand';
import type { ViewAtlasState } from '../storeFactory';

/** What a write of `next` over `previous` comes to: `next` as given, or a copy with what follows from it. `replace`: `next` is the whole state. */
export type Settle = (previous: ViewAtlasState, next: Partial<ViewAtlasState>, replace: boolean) => Partial<ViewAtlasState>;

type SetState = (partial: unknown, replace?: boolean) => void;
type Creator = (set: SetState, get: () => ViewAtlasState, api: { setState: SetState }) => unknown;

/** A middleware of a view store. */
export type ViewMiddleware = <
  T,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
>(config: StateCreator<T, Mps, Mcs>) => StateCreator<T, Mps, Mcs>;

/** What the state holds of `key` after the write. */
export function valueAfter<K extends keyof ViewAtlasState>(previous: ViewAtlasState, next: Partial<ViewAtlasState>, replace: boolean, key: K): ViewAtlasState[K] | undefined {
  return replace || Object.hasOwn(next, key) ? next[key] : previous[key];
}

/**
 * Settles every write of a view store in that write, so no listener sees the state unsettled. Around
 * `withHistory`, whose undo and redo write below the other middleware.
 */
export function settledWrites(settle: Settle): ViewMiddleware {
  const middleware = (config: Creator): Creator => (set, get, api) => {
    const settled = (write: SetState): SetState => (partial, replace) => write((previous: ViewAtlasState) => {
      const next = (typeof partial === 'function' ? (partial as (state: ViewAtlasState) => unknown)(previous) : partial) as Partial<ViewAtlasState>;
      return next === previous ? next : settle(previous, next, replace === true);
    }, replace);
    api.setState = settled(api.setState);
    return config(settled(set), get, api);
  };
  return middleware as unknown as ViewMiddleware;
}
