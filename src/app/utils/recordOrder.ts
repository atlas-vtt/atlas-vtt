const orders = new WeakMap<object, ReadonlyMap<string, number>>();

/**
 * `keys` in the order `record` lists them, keys it lacks last: what an index found, asked in the
 * order a loop over the record would have met it. The order is worked out once per record, which
 * the store replaces on every change.
 */
export function inRecordOrder(record: Readonly<Record<string, unknown>>, keys: readonly string[]): string[] {
  if (keys.length < 2) return [...keys];
  let order = orders.get(record);
  if (!order) {
    order = new Map(Object.keys(record).map((key, index) => [key, index]));
    orders.set(record, order);
  }
  const at = order;
  return [...keys].sort((a, b) => (at.get(a) ?? Number.POSITIVE_INFINITY) - (at.get(b) ?? Number.POSITIVE_INFINITY));
}
