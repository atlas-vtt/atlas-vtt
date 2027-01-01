import { averageOf, numberOf } from './numberText';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/**
 * Two numbers a book prints side by side say the same thing twice ("+2 (12)", "13 (3d8)", "5 [14]", "18 (+4)").
 * What holds between them in the other statblocks must hold in each, so a digit or a sign misread shows.
 */

interface Pair { readonly first: number; readonly second: number; readonly dice: boolean }

function pairOf(value: string): Pair | null {
  const match = /^([+\u2212\u2013-]?\d+)\s*(?:[([]([^()[\]]*)[)\]]|([+\u2212\u2013-]\d+)(?!\S))/.exec(value);
  const beside = (match?.[2] ?? match?.[3] ?? '').trim();
  if (!match?.[1] || !beside) return null;
  const first = numberOf(match[1]);
  const average = averageOf(beside);
  if (average !== null) return { first, second: average, dice: true };
  return /^[+\u2212\u2013-]?\d+$/.test(beside) ? { first, second: numberOf(beside), dice: false } : null;
}

/** What may stay the same from one statblock to the next: the difference, the sum. */
const RELATIONS: readonly ((pair: Pair) => number)[] = [({ first, second }) => first - second, ({ first, second }) => first + second];

const LEAST_WITNESSES = 4;
const AGREE = 0.8;

/** Whether the pair breaks what holds between the others. */
function breaks(pair: Pair, others: readonly Pair[]): boolean {
  if (others.length < LEAST_WITNESSES) return false;
  // "18 (+4)": one score has one modifier, wherever it is printed.
  const same = others.filter((other) => other.first === pair.first);
  if (same.length >= 3 && same.filter((other) => other.second !== pair.second).length >= AGREE * same.length) return true;
  return RELATIONS.some((relation) => {
    const counts = new Map<number, number>();
    for (const other of others) counts.set(relation(other), (counts.get(relation(other)) ?? 0) + 1);
    const [usual, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    return count >= AGREE * others.length && relation(pair) !== usual;
  });
}

/** Values of one property, or of one printed table, are witnesses for each other. */
const witnessOf = (item: SchemaItem): string => item.table ?? item.property;

/** The items whose two numbers do not agree as their siblings' do. */
export function disagreeing(blocks: readonly SchemaBlock[]): Set<SchemaItem> {
  const found = blocks.flatMap((block) => block.items).filter((item) => item.kind === 'value').flatMap((item) => {
    const pair = pairOf(item.value);
    return pair ? [{ item, pair }] : [];
  });
  const groups = Map.groupBy(found, ({ item, pair }) => `${witnessOf(item)} ${pair.dice ? 'dice' : ''}`);
  return new Set([...groups.values()].flatMap((own) => own.filter(({ item, pair }) => breaks(pair, own.filter((other) => other.item !== item).map((other) => other.pair))).map(({ item }) => item)));
}
