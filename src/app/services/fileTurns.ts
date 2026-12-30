/** The last task of each file that has one under way, by its path. */
const turns = new Map<string, Promise<unknown>>();

/**
 * Runs `task` once every earlier one for the file at `path` has settled, so what one reads, compares and writes comes
 * from no other's half-done write. Never from inside a task for the same file: it would wait for itself.
 */
export function inFileTurn<T>(path: string, task: () => Promise<T>): Promise<T> {
  const result = (turns.get(path) ?? Promise.resolve()).then(task);
  const settled = result.then(() => undefined, () => undefined).then(() => { if (turns.get(path) === settled) turns.delete(path); });
  turns.set(path, settled);
  return result;
}
