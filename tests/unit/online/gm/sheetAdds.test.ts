import { describe, expect, it } from 'vitest';
import { parseBookStatblock, type SheetNode } from '../../../../src/app/online/protocol/index.ts';
import { statblockSheet } from '../../../../src/app/online/gm/book/statblockSheet.ts';
import type { StatblockTemplate } from '../../../../src/app/statblocks/model/templateTypes';
import { resolveNative } from '../../../../src/app/statblocks/resolve/resolveStatblock';
import { templateOf } from './statblockNotes.ts';

/** Which values of a player's sheet say they may be added to the next roll. */
const TEMPLATE: StatblockTemplate = {
  ...templateOf([
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'prof', label: 'Proficiency', type: 'number' }, { key: 'luck', label: 'Luck', type: 'number' }, { key: 'secret', label: 'Doom', type: 'number' },
    { key: 'motto', label: 'Motto', type: 'text' }, { key: 'none', label: 'Ki', type: 'number' }, { key: 'skills', label: 'Skills', type: 'pairs' },
    { key: 'cr', label: 'Challenge', type: 'rating' },
  ], [
    { id: 'prof0001', type: 'stat', field: 'prof', look: 'run-in', display: 'signed', addsToRolls: true },
    { id: 'prof0002', type: 'stat', field: 'prof', look: 'run-in' },
    { id: 'luck0001', type: 'stat', field: 'luck', look: 'run-in', pattern: '{luck} points', addsToRolls: true },
    { id: 'moto0001', type: 'stat', field: 'motto', look: 'run-in', addsToRolls: true },
    { id: 'none0001', type: 'stat', field: 'none', look: 'run-in', addsToRolls: true },
    { id: 'dooom001', type: 'stat', field: 'secret', look: 'run-in', addsToRolls: true },
    { id: 'metr0001', type: 'metric', fields: ['prof', 'secret'], addsToRolls: true },
    { id: 'chal0001', type: 'stat', field: 'cr', look: 'run-in', label: 'Proficiency by rating', pattern: '+{cr|lookup:pb}', addsToRolls: true },
    { id: 'skil0001', type: 'pairs', field: 'skills', addsToRolls: true },
  ]),
  players: { secret: 'hidden' },
  lookups: { pb: { '1/2': '2' } },

};
const RECORD = { statblock: true, 'atlas-template': TEMPLATE.id, name: 'Mira', prof: 3, luck: 2, secret: 9, motto: 'Onwards', cr: '1/2', skills: { stealth: 4 } };

function sent(): SheetNode[] {
  const resolved = resolveNative('Mira.md', { kind: 'atlas', templateId: TEMPLATE.id }, RECORD, { get: () => ({ template: TEMPLATE, name: 'T', status: 'ok', builtIn: false, path: null }) } as unknown as Parameters<typeof resolveNative>[3]);
  const drawn = statblockSheet({ resolved, definitions: [], resources: undefined } as unknown as Parameters<typeof statblockSheet>[0]);
  const statblock = parseBookStatblock(JSON.parse(JSON.stringify(drawn && 'statblock' in drawn ? drawn.statblock : drawn)));
  if (!statblock) throw new Error('no statblock the page would read');
  return [...statblock.blocks];
}

describe('values a player may add to their next roll', () => {
  it('are the whole numbers the template lets be added, with their number where a text dresses it, and nothing hidden', () => {
    const values = sent().flatMap((node) => (node.k === 'value' ? [node.value] : node.k === 'metric' ? node.values : []));
    expect(values.filter(({ adds }) => adds !== undefined).map(({ label, adds }) => [label, adds])).toEqual([
      ['Proficiency', { id: 'prof', number: 3 }], ['Luck', { id: 'luck', number: 2 }], ['Proficiency', { id: 'prof', number: 3 }], ['Proficiency by rating', { id: 'cr', number: 2 }], ['Skills', { id: 'skills' }],
    ]);
    expect(JSON.stringify(sent())).not.toContain('Doom');
  });
});
