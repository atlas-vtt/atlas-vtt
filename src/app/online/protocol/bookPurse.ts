import { MAX_PURSE_ROWS, type PurseRow } from './bookItems.ts';
import { MAX_TOKEN_VALUE } from './tokenUI.ts';

/** Digits in groups of three, one separator throughout: 1,200 and 1.200.000, but neither 1.5 nor 1,20. */
const GROUPED = /^\d{1,3}(?:([\s,.'’_])\d{3}(?:\1\d{3})*)$/;

/** An amount of coins as typed: a whole number, its thousands set apart or not, and nothing for none. Null for anything else, a fraction included. */
export function parseAmount(text: string): number | null {
  const typed = text.trim();
  if (typed === '') return 0;
  if (!/^\d+$/.test(typed) && !GROUPED.test(typed)) return null;
  const amount = Number(typed.replace(/\D/g, ''));
  return amount <= MAX_TOKEN_VALUE ? amount : null;
}

/** Whether two names say the same coin: in any case. */
export const coinKey = (name: string): string => name.trim().toLowerCase();

export const samePurse = (a: readonly PurseRow[], b: readonly PurseRow[]): boolean =>
  a.length === b.length && a.every((row, index) => row.name === b[index]?.name && row.amount === b[index]?.amount);

/** A purse's rows by coin, a second row of one name apart from the first. */
function byCoin(purse: readonly PurseRow[]): Map<string, PurseRow> {
  const rows = new Map<string, PurseRow>();
  for (const row of purse) {
    const name = coinKey(row.name);
    let key = name;
    for (let count = 2; rows.has(key); count += 1) key = `${name}\n${count}`;
    rows.set(key, row);
  }
  return rows;
}

/**
 * What an edit of a purse means, wherever it is made: a change against what its fields showed. Coins
 * that came or went while it was being written (`held` is the purse as it is now, `shown` what the
 * fields said when the edit began, `typed` what they say now) stay come or gone, and the edit takes
 * no more than there is. A coin's row taken away takes the coins it showed; what has come since stays.
 * Null where the purse holds no more kinds of coin, or no more of one.
 */
export function editedPurse(held: readonly PurseRow[], shown: readonly PurseRow[], typed: readonly PurseRow[]): readonly PurseRow[] | null {
  const [has, showed, says] = [byCoin(held), byCoin(shown), byCoin(typed)];
  const amount = (rows: ReadonlyMap<string, PurseRow>, key: string): number => rows.get(key)?.amount ?? 0;
  const changed = (key: string): number => Math.max(0, amount(has, key) + amount(says, key) - amount(showed, key));
  const written = [...says].flatMap(([key, { name }]) => {
    // Its row went meanwhile, as a coin the party has none of any more does, and this edit adds none.
    const gone = showed.has(key) && !has.has(key) && changed(key) === 0;
    return gone ? [] : [{ name, amount: changed(key) }];
  });
  const others = [...has].flatMap(([key, row]) => {
    if (says.has(key)) return [];
    return !showed.has(key) ? [row] : changed(key) > 0 ? [{ ...row, amount: changed(key) }] : [];
  });
  const purse = [...written, ...others];
  return purse.length > MAX_PURSE_ROWS || purse.some((row) => row.amount > MAX_TOKEN_VALUE) ? null : purse;
}
