import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import type { ReadStatblock } from '../../../scanJob/scanJobTypes';
import { sameText } from '../exampleValues';
import type { BoxedStatblock } from '../boxes/boxTypes';
import type { FixBook, FixLearning, FixOutcome, PlacedFix } from './fixTypes';

/**
 * What became of each fix in a step, from what the rules and the spreads read before any value was
 * set on a single statblock (`read`, framed by `frames`): `none` where the fix's statblock is not
 * among them or the template it is read into has no such field, `kind` where its rule carried its value into another
 * statblock through the gate, else `statblock`. An earlier fix of a field (a value confirmed
 * as read included) that is now read otherwise on its statblock is listed under the last fix of that
 * field after it, where that one reaches the kind. Pure.
 */

function same(a: FieldValue | undefined, b: FieldValue | null | undefined): boolean {
  if (b === null) return a === undefined;
  if (a === undefined || b === undefined) return false;
  return typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a) === JSON.stringify(b) : sameText(a, b);
}

export function fixOutcomes(book: FixBook, fixes: readonly PlacedFix[], learnt: FixLearning, read: readonly ReadStatblock[], at: (statblock: BoxedStatblock) => number | null): FixOutcome[] {
  const place = fixes.map(({ fix }) => at(fix.statblock));
  const given = new Map(learnt.values.map((value) => [value.fix, value.value]));
  const reaches = (index: number): boolean => learnt.ruled.has(index);
  const held = fixes.map((placed, index) => {
    const statblock = read[place[index] ?? -1];
    const value = given.get(index);
    return !statblock || value === undefined || same(statblock.fields[placed.fix.key], value);
  });
  const outcomes = fixes.map(({ fix, record }, index): FixOutcome => {
    const found = place[index] !== null && (book.field(record, fix.key) !== undefined || book.template(record) === null);
    return { fix: index, reach: !found ? 'none' : reaches(index) ? 'kind' : 'statblock', contradicts: [] };
  });
  return outcomes.map((outcome, index) => {
    const key = fixes[index]?.fix.key;
    if (!reaches(index) || fixes.findLastIndex((each) => each.fix.key === key) !== index) return outcome;
    const contradicts = held.flatMap((kept, earlier) => (!kept && earlier < index && fixes[earlier]?.fix.key === key ? [earlier] : []));
    return contradicts.length > 0 ? { ...outcome, contradicts } : outcome;
  });
}
