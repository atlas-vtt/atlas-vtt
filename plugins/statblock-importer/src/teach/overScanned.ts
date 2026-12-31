import { overlapArea, rectArea } from '../geometry/rect';
import type { ReadStatblock, StatblockFields } from '../scanJob/scanJobTypes';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';

/**
 * A teaching step's reading of a scanned Book the scan reader read first, as its Draft takes it. Every statblock the
 * scan reader read stays with its values, and the step adds what it found where the scan reader read nothing. A statblock
 * fixed takes the step's value of the key fixed, the fix's own value worked out as on a book with text, and loses the
 * scan reader's doubts about it (where the step does not find it, the value the book view set as it was pointed at stands); any other
 * statblock the step pairs with one the scan reader read takes the step's reading of a fixed key where the scan reader
 * doubted that value and the user did not confirm it. "Right" changes no value, of the statblock confirmed or any other: it only takes the scan reader's
 * doubts about it away. Measured on the corpus's two scanned books against an outside truth
 * (`scanFirst.corpus.test.ts`): laying the step's statblocks over the scan reader's took values right from 95 % to
 * 28-65 % after the first box, and putting a fixed value's step reading on every statblock lowered values right after
 * eight fixes from 98.5 to 85.6 % and from 96.1 to 88.8 %, where this keeps 98.5 and 96.1. Pure.
 */

/** Two statblocks are one where their first pages agree and they share at least half of the smaller one's ground. */
const SAME_GROUND = 0.5;

type Framed = Pick<ReadStatblock, 'page' | 'rect'>;

export function same(a: Framed, b: Framed): boolean {
  return a.page === b.page && overlapArea(a.rect, b.rect) >= SAME_GROUND * Math.min(rectArea(a.rect), rectArea(b.rect));
}

function fixedOn(fix: FieldFix, statblock: Framed): boolean {
  const [first] = fix.statblock.parts;
  return first !== undefined && same({ page: first.page, rect: first.rect }, statblock);
}

const about = (path: string, keys: ReadonlySet<string>): boolean => keys.has(path) || keys.has(path.split('.')[0] ?? path);

/** `scanned` with the step's reading of `keys` from `taught`, and without its doubts about the keys `fixed` here. */
function taking(scanned: ReadStatblock, taught: ReadStatblock, keys: ReadonlySet<string>, fixed: ReadonlySet<string>): ReadStatblock {
  if (keys.size === 0 && fixed.size === 0) return scanned;
  const fields: Record<string, StatblockFields[string]> = { ...scanned.fields };
  const regions: Record<string, NonNullable<ReadStatblock['regions']>[string]> = { ...scanned.regions };
  for (const key of keys) {
    const value = taught.fields[key];
    if (value === undefined) delete fields[key];
    else fields[key] = value;
    const region = taught.regions?.[key];
    if (region) regions[key] = region;
    else delete regions[key];
  }
  const gone = new Set([...keys, ...fixed]);
  const doubts = [...scanned.doubts.filter((doubt) => !doubt.paths.some((path) => about(path, gone))), ...taught.doubts.filter((doubt) => doubt.paths.some((path) => about(path, keys)))];
  return { ...scanned, fields, doubts, ...(scanned.regions || taught.regions ? { regions } : {}) };
}

/** `framed`: the statblocks, by id, whose frame the user set by hand after drawing it: read as they framed them. */
export function overScanned(taught: readonly ReadStatblock[], read: readonly ReadStatblock[], fixes: readonly FieldFix[], framed: ReadonlySet<string> = new Set()): ReadStatblock[] {
  const byHand = taught.filter(({ of }) => of !== undefined && framed.has(of));
  const scanned = read.filter((statblock) => !byHand.some((other) => same(other, statblock)));
  const changing = fixes.filter((fix) => fix.value.kind !== 'right');
  const fixedKeys = new Set(changing.map((fix) => fix.key));
  // A box drawn over a statblock the scan reader read is that statblock: it takes its values, which are the better ones.
  const kept = scanned.map((found) => {
    const boxed = taught.find((other) => other.of !== undefined && same(other, found));
    const twin = boxed ?? taught.find((other) => same(other, found));
    if (!twin) return found;
    const statblock = boxed?.of === undefined ? found : { ...found, of: boxed.of };
    const confirmed = new Set(fixes.filter((fix) => fix.value.kind === 'right' && fixedOn(fix, statblock)).map((fix) => fix.key));
    const doubted = [...fixedKeys].filter((key) => !confirmed.has(key) && statblock.doubts.some((doubt) => doubt.paths.some((path) => about(path, new Set([key])))));
    const here = new Set(changing.filter((fix) => fixedOn(fix, statblock)).map((fix) => fix.key));
    return taking(statblock, twin, new Set([...doubted, ...here]), new Set([...here, ...confirmed]));
  });
  return [...kept, ...taught.filter((statblock) => !scanned.some((other) => same(other, statblock)))];
}
