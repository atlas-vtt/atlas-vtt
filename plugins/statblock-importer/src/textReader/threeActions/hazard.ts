import { normKey } from '../../detect/textNorm';
import { ATTACK, abilityOf } from './abilities';
import { withSigns } from './actionCost';
import { readArmour, readHitPoints, type Beside } from './defences';
import { NO_TEXT, type PlacedText } from './placedText';
import type { ReadValues } from './readValues';
import type { StatItem } from './statblockItems';

/** A hazard's items as the values of the hazard template. Pure. */

const TEXTS = new Set(['stealth', 'description', 'disable', 'routine', 'reset']);
const HIT_POINTS = /^(?:hp|hardness)$/i;

export function readHazard(values: ReadValues, prose: PlacedText, items: readonly StatItem[]): void {
  const complexity = /^Complexity\s+(.*)$/s.exec(prose.text)?.[1];
  if (complexity) values.entry('actions', { name: 'Complexity', desc: complexity }, prose);
  else values.put('description', withSigns(prose.text), prose);
  const beside: Beside = { named: [], notes: [] };
  for (const item of items) {
    const { name, body } = item;
    const key = normKey(name);
    if (TEXTS.has(key)) values.put(key, withSigns(body.text), body);
    else if (key === 'ac') readArmour(values, body, beside);
    else if (HIT_POINTS.test(key)) readHitPoints(values, name, body, beside);
    else if (ATTACK.test(name)) values.entry('actions', { name, desc: withSigns(body.text) }, body);
    else values.entry('actions', abilityOf(item, true), body);
  }
  // The template has no line for what is said beside the numbers.
  const said = [...beside.notes, ...beside.named.map(({ text }) => text)];
  if (said.length > 0) values.entry('actions', { name: '', desc: said.join('; ') }, beside.named[0] ?? NO_TEXT);
}
