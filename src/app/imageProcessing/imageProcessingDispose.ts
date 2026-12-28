/** Listeners notified when `disposeImageProcessing` runs at plugin unload. */
const listeners = new Set<() => void>();

/** Registers a cleanup callback to run when image processing stops at plugin unload. */
export function onImageProcessingDispose(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Runs every registered unload cleanup callback. */
export function notifyImageProcessingDisposed(): void {
  for (const listener of listeners) listener();
}
