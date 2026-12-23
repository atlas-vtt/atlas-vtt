/** Runs `task` for every item, at most `parallel` at a time, and returns the results in the items' order. */
export async function inPool<T, R>(items: readonly T[], parallel: number, task: (item: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array<R>(items.length);
  const workers = Math.max(1, Math.min(parallel, items.length));
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) {
      results[index] = await task(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}
