import type { FieldKey, FieldValue, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { parseDiceNotation } from '../../atlasModel/statblocks/values/diceNotation';
import { DICE, normKey } from '../../detect/textNorm';
import type { ConfidenceFactor } from './fillTypes';
import { DOUBT } from '../../rules/weights';

/**
 * System checks (§6.6): they lower confidence and say why, and never change a value. Hit dice and
 * hit points must agree (the points lie between the least and the most the dice can roll); a text
 * value must not hold another label of the book (a label the reading missed has merged two values).
 */

function diceRange(text: string): { min: number; max: number } | null {
  const notation = parseDiceNotation(text);
  if (!notation?.dice.length) return null;
  let min = notation.modifier;
  let max = notation.modifier;
  for (const term of notation.dice) {
    min += term.sign === 1 ? term.count : -term.count * term.sides;
    max += term.sign === 1 ? term.count * term.sides : -term.count;
  }
  return { min, max };
}

export function hitDiceCheck(values: ReadonlyMap<FieldKey, FieldValue | undefined>, fields: ReadonlyMap<FieldKey, TemplateField>): Map<FieldKey, ConfidenceFactor> {
  const out = new Map<FieldKey, ConfidenceFactor>();
  const dice = [...fields.values()].find((field) => field.type === 'dice' && /hit/.test(normKey(`${field.key} ${field.label}`)));
  const points = [...fields.values()].find((field) => field.meaning === 'hit-points' && field.type === 'number');
  if (!dice || !points) return out;
  const roll = values.get(dice.key);
  const hp = values.get(points.key);
  if (typeof roll !== 'string' || typeof hp !== 'number' || !DICE.test(roll)) return out;
  const range = diceRange(roll);
  if (!range) return out;
  const fits = hp >= range.min && hp <= range.max;
  const factor = fits
    ? { sentence: `${hp} hit points lie within what ${roll} rolls.`, effect: 1 }
    : { sentence: `${hp} hit points lie outside what ${roll} rolls (${range.min}\u2013${range.max}).`, effect: DOUBT };
  out.set(points.key, factor);
  out.set(dice.key, factor);
  return out;
}

/**
 * A label of the book followed by a number or a colon inside a value, or a label printed as the
 * book prints it (same case) after a comma: two values merged ("1 charm, MV near (climb)").
 */
export function holdsLabel(text: string, labels: readonly { readonly label: string; readonly printed: string }[]): string | null {
  const key = ` ${normKey(text)} `;
  for (const { label, printed } of labels) {
    if (label.length < 2 || !key.includes(` ${label} `)) continue;
    const before = new RegExp(`(?:^|[\\s,;|])${label.replace(/ /g, '\\s+')}\\s*(?::|[+\\-]?\\d)`, 'i');
    if (before.test(text)) return label;
    const asPrinted = new RegExp(`[,;]\\s*${escaped(printed)}\\s+\\S`);
    if (/\p{Lu}/u.test(printed) && asPrinted.test(text)) return label;
  }
  return null;
}

function escaped(text: string): string {
  return text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

/** Words a value cannot end on: the sentence or list goes on past where the reading cut it. */
const DANGLING = /\s(?:or|and|of|the|a|an|with|to|for|in|on|by|plus)$|\S\s*[,;:(\u2014]$|\p{L}-$/iu;

/**
 * Where a text value was cut (§6.6 boundary check): it ends on a word that leads on ("2 greatclub
 * +7 (2d8) or"), or a description opens in lower case, in the middle of a sentence ("a single
 * spiral horn.").
 */
export function cutValue(text: string, description: boolean): string | null {
  const value = text.trim();
  if (DANGLING.test(value)) return `"${value}" ends where its sentence goes on: the rest may have gone elsewhere.`;
  if (description && /^\p{Ll}/u.test(value)) return `"${value.slice(0, 40)}" begins in the middle of a sentence: its start may have gone elsewhere.`;
  return null;
}
