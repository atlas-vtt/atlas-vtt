import { normKey } from '../../detect/textNorm';
import { abilityOf, ATTACK, attackOf, isSpells, namedOnly, spellsOf } from './abilities';
import { readArmour, readAttributes, readHitPoints, readPerception, type Beside } from './defences';
import { withSigns } from './actionCost';
import type { ReadValues } from './readValues';
import type { StatItem } from './statblockItems';

/** A creature's items as the values of the creature template: its abilities go by where they are printed, before its defences, among them or after its Speed. Pure. */

const TEXTS: Readonly<Record<string, string>> = { languages: 'languages', skills: 'skills', items: 'items' };
const HIT_POINTS = /^(?:hp|hardness)$/i;
/** What every creature is printed with. */
const ALWAYS = ['level', 'perception', 'attributes', 'ac', 'fort', 'ref', 'will', 'hp', 'speed'];

type Section = 'interaction_abilities' | 'defensive_abilities' | 'offensive_abilities';

const ENDS_IN_NUMBER = / \d+$/;

/** An ability's name without the number it is printed with ("fast healing 5"). */
const bare = (name: string): string => normKey(name.replace(/\(.*$/s, '')).replace(/ \d+$/, '');

export function readCreature(values: ReadValues, items: readonly StatItem[]): void {
  const beside: Beside = { named: [], notes: [] };
  let section: Section = 'interaction_abilities';
  const abilities: { readonly section: Section; readonly item: StatItem }[] = [];
  for (const item of items) {
    const { name, body } = item;
    const key = normKey(name);
    if (key === 'perception') readPerception(values, body);
    else if (key === 'str') readAttributes(values, name, body);
    else if (key === 'ac') {
      readArmour(values, body, beside);
      section = 'defensive_abilities';
    } else if (HIT_POINTS.test(key)) readHitPoints(values, name, body, beside);
    else if (key === 'speed') {
      values.put('speed', body.text, body);
      section = 'offensive_abilities';
    } else if (TEXTS[key] !== undefined && section === 'interaction_abilities') values.put(TEXTS[key], withSigns(body.text), body);
    else if (ATTACK.test(name)) readAttack(values, item);
    else if (isSpells(item)) values.entry('spellcasting', spellsOf(item), body);
    else abilities.push({ section, item });
  }
  const own = new Map(items.map(({ name }) => [bare(name), name]));
  for (const mention of beside.named) {
    const entry = namedOnly(mention);
    const printed = own.get(bare(entry.name));
    // An ability with a text of its own says more there than its name on this line does, but for the number only this line gives.
    if (printed === undefined) values.entry('defensive_abilities', entry, mention);
    else if (ENDS_IN_NUMBER.test(entry.name) && !/\d/.test(printed)) beside.notes.push(mention.text);
  }
  for (const { section: list, item } of abilities) values.entry(list, abilityOf(item, list !== 'interaction_abilities'), item.body);
  if (beside.notes.length > 0) values.put('save_notes', beside.notes.join('; '));
  for (const key of ALWAYS) if (values.fields[key] === undefined) values.doubt(key);
}

function readAttack(values: ReadValues, item: StatItem): void {
  const attack = attackOf(item);
  const list = values.fields.strikes;
  if (!attack) values.doubt(`strikes.${Array.isArray(list) ? list.length : 0}`);
  values.entry('strikes', attack ?? { ...abilityOf(item, true), type: item.name, name: null }, item.body);
}
