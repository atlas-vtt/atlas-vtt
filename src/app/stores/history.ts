import type { StoreApi } from 'zustand';
import type { HistoryState } from './history/historyStore';

export { HISTORY_LIMIT, type HistorySnapshot, type HistoryStep, type UndoDepths } from './history/trackedSlice';
export type { HistoryState } from './history/historyStore';
export { withHistory } from './history/historyMiddleware';

/** Anything store-shaped; the bound zustand store and plain `StoreApi` both qualify. */
export type HistoryHost = Pick<StoreApi<unknown>, 'getState'>;

type HistoryCapableStore = HistoryHost & { temporal?: StoreApi<HistoryState> };

/** Returns the history store attached to a view store, or null for stores without one. */
export function getHistoryStore(store: HistoryHost): StoreApi<HistoryState> | null {
  return (store as HistoryCapableStore).temporal ?? null;
}

export function beginHistoryTransaction(store: HistoryHost): void {
  getHistoryStore(store)?.getState().beginTransaction();
}

export function endHistoryTransaction(store: HistoryHost): void {
  getHistoryStore(store)?.getState().endTransaction();
}

export function discardHistoryTransaction(store: HistoryHost): void {
  getHistoryStore(store)?.getState().discardTransaction();
}

export function abandonHistoryTransaction(store: HistoryHost): void {
  getHistoryStore(store)?.getState().abandonTransaction();
}

export function runHistoryTransaction<T>(store: HistoryHost, fn: () => T): T {
  const history = getHistoryStore(store);
  return history ? history.getState().transaction(fn) : fn();
}

export function runUntracked<T>(store: HistoryHost, fn: () => T): T {
  const history = getHistoryStore(store);
  return history ? history.getState().untracked(fn) : fn();
}

/**
 * Whether an undo or redo is writing the store right now. Its listeners hear of the write while
 * it is; what they write then is Atlas's own (`runUntracked`), never the GM's next step.
 */
export function isHistoryTravelling(store: HistoryHost): boolean {
  return getHistoryStore(store)?.getState().isTravelling() ?? false;
}

/** Whether a gesture or a panel has a transaction open on the store: what it writes is not a step yet. */
export function isHistoryTransactionOpen(store: HistoryHost): boolean {
  return getHistoryStore(store)?.getState().isInTransaction() ?? false;
}

/** Calls `listener` whenever the store's outermost transaction has closed, with a step or without; returns what stops it. A store without a history opens none. */
export function onHistoryTransactionClosed(store: HistoryHost, listener: () => void): () => void {
  return getHistoryStore(store)?.getState().onTransactionClosed(listener) ?? (() => undefined);
}
