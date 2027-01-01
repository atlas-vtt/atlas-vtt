/** One order for what several statblocks print, and for each statblock the most of it that stands in that order. */

export interface Placed {
  readonly id: string;
  /** What it costs to leave it out of the order. */
  readonly weight: number;
}

/** How often one id stands before another, statblock by statblock, by the first place of each. */
function precedence(rows: readonly (readonly string[])[]): (a: string, b: string) => number {
  const before = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const own = [...new Set(row)];
    own.forEach((a, at) => {
      const after = before.get(a) ?? new Map<string, number>();
      for (const b of own.slice(at + 1)) after.set(b, (after.get(b) ?? 0) + 1);
      before.set(a, after);
    });
  }
  return (a, b) => before.get(a)?.get(b) ?? 0;
}

/**
 * The ids in the order most statblocks print them. The most common come first into it, each where it contradicts the
 * fewest statblocks and as far up as that allows, so the order the statblocks were found in decides nothing.
 */
export function commonOrder(rows: readonly (readonly string[])[]): string[] {
  const seen = new Map<string, number>();
  for (const row of rows) for (const id of new Set(row)) seen.set(id, (seen.get(id) ?? 0) + 1);
  const before = precedence(rows);
  const order: string[] = [];
  for (const [id] of [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    let against = order.reduce((sum, other) => sum + before(other, id), 0);
    let [best, at] = [against, 0];
    order.forEach((other, index) => {
      against += before(id, other) - before(other, id);
      if (against < best) [best, at] = [against, index + 1];
    });
    order.splice(at, 0, id);
  }
  return order;
}

/** The indices of the heaviest run of `row` that keeps to `order`; each id is taken once. */
export function keptInOrder(row: readonly (Placed | null)[], order: ReadonlyMap<string, number>): Set<number> {
  const best: { weight: number; from: number }[] = [];
  let last = -1;
  row.forEach((item, at) => {
    const rank = item ? order.get(item.id) : undefined;
    best.push({ weight: -Infinity, from: -1 });
    if (!item || rank === undefined) return;
    let [weight, from] = [0, -1];
    for (let earlier = 0; earlier < at; earlier++) {
      const other = row[earlier];
      const sum = best[earlier]?.weight ?? -Infinity;
      if (other && (order.get(other.id) ?? Infinity) < rank && sum > weight) [weight, from] = [sum, earlier];
    }
    best[at] = { weight: weight + item.weight, from };
    if (last < 0 || (best[at]?.weight ?? 0) > (best[last]?.weight ?? 0)) last = at;
  });
  const kept = new Set<number>();
  for (let at = last; at >= 0; at = best[at]?.from ?? -1) kept.add(at);
  return kept;
}
