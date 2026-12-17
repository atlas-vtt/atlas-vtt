/**
 * A 5E character sheet as the vault's own "5E Character" holds it, with what an older Atlas left in it
 * (a `reset` on each spell slot row, the `refills` list recovery buttons replaced) and its "version" raised
 * by hand: the shape of the community 5E sheet that opened as made with a newer Atlas.
 */

import { parseTemplate } from '../../src/app/statblocks/format/parseTemplate';
import { serializeTemplate } from '../../src/app/statblocks/format/templateFormat';
import { FIVE_E_2014_MONSTER } from '../../src/app/statblocks/presets/fiveE2014';

const LEVELS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

export const RAISED_CHARACTER_ID = 'fivee-character-q7m2ka';

/** The leftovers an older Atlas wrote, which this one does not read. */
export const SPELL_SLOTS = { key: 'spell_slots', label: 'Spell slots', type: 'counters', counterRows: LEVELS.map((level) => ({ name: `${level} level`, max: 0, reset: 'Long rest' })) };
export const REFILLS = [{ name: 'Short rest' }, { name: 'Long rest', includes: ['Short rest'] }, { name: 'Dawn' }];

/** The file's JSON. */
export function raisedCharacterJson(version = 2): Record<string, unknown> {
  const builtIn = JSON.parse(serializeTemplate(parseTemplate(FIVE_E_2014_MONSTER.template, { allowBuiltIn: true }).template!)) as {
    fields: unknown[];
    layout: { blocks: unknown[] };
  };
  return {
    ...builtIn,
    id: RAISED_CHARACTER_ID,
    version,
    fields: [...builtIn.fields, SPELL_SLOTS],
    layout: { ...builtIn.layout, blocks: [...builtIn.layout.blocks, { id: 'slots001', type: 'counters', field: 'spell_slots' }] },
    refills: REFILLS,
  };
}

/** The file's text. */
export function raisedCharacterText(version = 2): string {
  return `${JSON.stringify(raisedCharacterJson(version), null, 2)}\n`;
}
