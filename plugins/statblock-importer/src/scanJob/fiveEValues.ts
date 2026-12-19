import { builtInTemplate } from '../atlasModel/statblocks/library/builtInTemplates';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { modOf } from '../scan/fiveE/abilityScores';
import { fieldsOf } from './book/fieldChanges';
import type { StatblockFields } from './scanJobTypes';

/**
 * A statblock read into Atlas's built-in template for the 5E 2024 layout, by either Statblock reader,
 * as the values of that template in the shapes Atlas's own SRD 5.2.1 statblocks have there, so a
 * book's notes show and roll as those do whichever reader read it: every ability's save under its
 * key, the skills under their names, dice with a plain minus, the challenge rating as text. The
 * readers keep their own shapes until here: the printed bonuses as one-key records (`{ wisdom: 5 }`).
 */

/** The built-in template the values are written for. */
export const FIVE_E_TEMPLATE_ID = 'builtin:5e-2024-monster';

/** Strength to Charisma as the template keys them. */
const ABILITY_KEYS: readonly string[] = builtInTemplate(FIVE_E_TEMPLATE_ID)?.template.fields.find((field) => field.key === 'stats')?.slotKeys ?? [];

/** The bonuses of a value read as one-key records, or as one record. */
function bonuses(value: unknown): [string, number][] {
  const records = Array.isArray(value) ? value : [value];
  return records.flatMap((record) => (isPlainRecord(record) ? Object.entries(record).filter((entry): entry is [string, number] => typeof entry[1] === 'number') : []));
}

/** The save of every ability that has a score: the one read where it is more than the modifier, else the modifier. */
function everySave(stats: readonly unknown[], printed: readonly [string, number][]): Record<string, number> {
  const read = new Map(printed);
  const saves: Record<string, number> = {};
  ABILITY_KEYS.forEach((key, index) => {
    const score = stats[index];
    if (typeof score === 'number') saves[key] = read.get(key) ?? modOf(score);
  });
  return saves;
}

/** "sleight_of_hand" → "Sleight of Hand": a skill's name as the statblock prints it. */
function skillName(key: string): string {
  return key.split('_').filter((word) => word !== '').map((word, at) => (at > 0 && word === 'of' ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(' ');
}

/** One value in the shape the template's statblocks have it, as a fix sets it; saves are worked out with the scores (`fiveEValues`). */
export function inShape(key: string, value: unknown): unknown {
  // Text the reading could not read as skills stays as printed: the value card shows it to be fixed.
  if (key === 'skillsaves' && typeof value !== 'string') return Object.fromEntries(bonuses(value).map(([skill, bonus]) => [skillName(skill), bonus]));
  if (key === 'hit_dice' && typeof value === 'string') return value.replace(/−/g, '-');
  if (key === 'cr' && typeof value === 'number') return String(value);
  return value;
}

/** The values in the order they were read; the saves follow the scores, and stand alone where no score was read. */
export function fiveEValues(fields: object): StatblockFields {
  const read: [string, unknown][] = Object.entries(fields);
  const printed = bonuses(read.find(([key]) => key === 'saves')?.[1]);
  const stats = read.find(([key]) => key === 'stats')?.[1];
  const values: Record<string, unknown> = {};
  for (const [key, value] of read) {
    if (key === 'saves') continue;
    values[key] = inShape(key, value);
    if (key === 'stats' && Array.isArray(value)) values.saves = everySave(value, printed);
  }
  if (!Array.isArray(stats) && printed.length > 0) values.saves = Object.fromEntries(printed);
  return fieldsOf(values);
}
