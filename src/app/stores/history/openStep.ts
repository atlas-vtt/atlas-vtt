import { getHistoryStore, isHistoryTransactionOpen, onHistoryTransactionClosed, type HistoryHost } from '../history';

/** Runs a write in its turn among all that wait for the store's open step. */
type TakeTurn = (write: () => void) => void;

const queues = new WeakMap<object, TakeTurn>();

/** What an open step belongs to: the store's history, which a store standing in for another (`PresentedStore`) shares with it. */
const stepOwner = (store: HistoryHost): object => getHistoryStore(store) ?? store;

/**
 * From now on what waits for the store's open step takes its turn in this queue, so that nothing overtakes it, until the
 * returned function ends that; a queue that took its place since keeps it.
 */
export function queueOfOpenStep(store: HistoryHost, take: TakeTurn): () => void {
  const owner = stepOwner(store);
  queues.set(owner, take);
  return () => {
    if (queues.get(owner) === take) queues.delete(owner);
  };
}

/**
 * Runs `write` at once, or the moment the undo step a gesture holds open on the store has closed, behind what waits
 * for it already: written into the open step it would be undone with it, or lose its own step where that is called off.
 */
export function afterOpenStep(store: HistoryHost, write: () => void): void {
  const take = queues.get(stepOwner(store));
  if (take) return take(write);
  if (!isHistoryTransactionOpen(store)) return write();
  const stop = onHistoryTransactionClosed(store, () => {
    stop();
    // The gesture that closed its step lets go of its tokens after that
    window.setTimeout(() => afterOpenStep(store, write), 0);
  });
}
