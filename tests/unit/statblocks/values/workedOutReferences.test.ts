import { describe, expect, it } from 'vitest';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { blockDisplay } from '../../../../src/app/statblocks/render/blockDisplay';
import { sheetState } from '../../../../src/app/statblocks/render/sheetState';
import { fillReferences } from '../../../../src/app/statblocks/values/fillReferences';
import { keysRead, statblockLookup, tracedStatblockLookup } from '../../../../src/app/statblocks/values/statblockLookup';
import { templateOf } from '../render/sheetTestKit';

const FIELDS: TemplateField[] = [
  { key: 'level', label: 'Level', type: 'number' },
  { key: 'tier', label: 'Tier', type: 'choice', options: ['noteworthy', 'heroic'] },
  { key: 'prof', label: 'Proficiency', type: 'number', formerKeys: ['pb'] },
  { key: 'mod', label: 'Modifier', type: 'number' },
  { key: 'initiative', label: 'Initiative', type: 'number' },
  { key: 'stats', label: 'Abilities', type: 'scores', slots: ['STR', 'DEX'] },
  { key: 'ac', label: 'AC', type: 'number' },
  { key: 'stride', label: 'Stride', type: 'text' },
];

const PROF: TemplateBlock = { id: 'prof0001', type: 'stat', field: 'prof', look: 'run-in', pattern: '+{level|lookup:proficiency}' };
const MOD: TemplateBlock = { id: 'mod00001', type: 'stat', field: 'mod', look: 'run-in', pattern: '{tier|lookup:tier_mod}' };
const INITIATIVE: TemplateBlock = {
  id: 'init0001', type: 'stat', field: 'initiative', look: 'run-in', whenEmpty: 'fallback', fallback: '{=floor((stats.1 - 10) / 2)|signed}',
};
const AC: TemplateBlock = { id: 'ac000001', type: 'stat', field: 'ac', look: 'run-in' };
const STRIDE: TemplateBlock = { id: 'strd0001', type: 'stat', field: 'stride', look: 'run-in', pattern: '{level} ft.' };

const LOOKUPS = { proficiency: { 1: '2', 5: '3', 9: '4' }, tier_mod: { noteworthy: '2', heroic: '4' } };
const TEMPLATE: StatblockTemplate = templateOf(FIELDS, [PROF, MOD, INITIATIVE, AC, STRIDE], LOOKUPS);

const cardText = (template: StatblockTemplate, block: TemplateBlock, record: Record<string, unknown>): string | undefined => {
  const display = blockDisplay(block, sheetState({ template, record, mode: 'view' }));
  return display?.text?.text;
};

describe('a reference to a value a block works out with its pattern', () => {
  it('reads what the card shows, by key, former key and label', () => {
    const record = { level: 5, tier: 'noteworthy' };
    const lookup = statblockLookup(TEMPLATE, record);

    expect(lookup('prof')).toBe(cardText(TEMPLATE, PROF, record));
    expect(lookup('prof')).toBe('+3');
    expect(lookup('pb')).toBe('+3');
    expect(lookup('proficiency')).toBe('+3');
    expect(lookup('mod')).toBe('2');
    expect(fillReferences('1d20 + @prof + @mod', lookup)).toMatchObject({ text: '1d20 + 3 + 2', unresolved: [] });
  });

  it('fills a value of the note that names it, as the card shows that value', () => {
    expect(cardText(TEMPLATE, AC, { level: 5, ac: '10 + @prof' })).toBe('13');
  });

  it('reads a fallback that works the value out from another field', () => {
    const record = { stats: [16, 14] };
    expect(statblockLookup(TEMPLATE, record)('initiative')).toBe('+2');
    expect(statblockLookup(TEMPLATE, record)('initiative')).toBe(cardText(TEMPLATE, INITIATIVE, record));
  });

  it('reads a field left blank in the note as worked out, and a stored value, zero included, over the pattern', () => {
    expect(statblockLookup(TEMPLATE, { level: 5, prof: '' })('prof')).toBe('+3');
    expect(statblockLookup(TEMPLATE, { level: 5, prof: 6 })('prof')).toBe(6);
    expect(statblockLookup(TEMPLATE, { tier: 'heroic', mod: 0 })('mod')).toBe(0);
    expect(statblockLookup(TEMPLATE, { level: 5, pb: 7 })('prof')).toBe(7);
  });

  it('reads nothing where the pattern has nothing to work from', () => {
    expect(statblockLookup(TEMPLATE, {})('prof')).toBeUndefined();
  });

  it('fills no number from a pattern that writes words', () => {
    const lookup = statblockLookup(TEMPLATE, { level: 5 });
    expect(lookup('stride')).toBe('5 ft.');
    expect(fillReferences('1d20 + @stride', lookup)).toMatchObject({ unresolved: ['stride'] });
  });

  it('reads nothing from a block the card hides by its condition or its section’s', () => {
    const fields: TemplateField[] = [
      { key: 'level', label: 'Level', type: 'number' },
      { key: 'active', label: 'Active', type: 'text' },
      { key: 'bonus', label: 'Bonus', type: 'number' },
      { key: 'edge', label: 'Edge', type: 'number' },
    ];
    const when = { field: 'active', is: 'equal', value: 'yes' } as const;
    const template = templateOf(fields, [
      { id: 'bon00001', type: 'stat', field: 'bonus', look: 'run-in', pattern: '{level|lookup:proficiency}', showWhen: when },
      { id: 'sec00001', type: 'section', showWhen: when, blocks: [{ id: 'edg00001', type: 'stat', field: 'edge', look: 'run-in', pattern: '{level|lookup:proficiency}' }] },
    ], LOOKUPS);

    expect(statblockLookup(template, { level: 5, active: 'no' })('bonus')).toBeUndefined();
    expect(statblockLookup(template, { level: 5, active: 'no' })('edge')).toBeUndefined();
    expect(statblockLookup(template, { level: 5, active: 'yes' })('bonus')).toBe('3');
    expect(statblockLookup(template, { level: 5, active: 'yes' })('edge')).toBe('3');
  });

  it('reads nothing, and stops, where worked-out values name each other in a circle', () => {
    const fields: TemplateField[] = [
      { key: 'level', label: 'Level', type: 'number' },
      { key: 'prof', label: 'Proficiency', type: 'number' },
      { key: 'a', label: 'A', type: 'number' },
      { key: 'b', label: 'B', type: 'number' },
      { key: 'from_a', label: 'From A', type: 'number' },
      { key: 'from_b', label: 'From B', type: 'number' },
    ];
    const template = templateOf(fields, [
      { id: 'prof0001', type: 'stat', field: 'prof', look: 'run-in', pattern: '{level|lookup:proficiency}' },
      { id: 'a0000001', type: 'stat', field: 'a', look: 'run-in', pattern: '{= from_b + 1 }' },
      { id: 'b0000001', type: 'stat', field: 'b', look: 'run-in', pattern: '{= from_a + 1 }' },
    ], LOOKUPS);

    expect(statblockLookup(template, { level: '@prof' })('prof')).toBeUndefined();
    expect(cardText(template, template.layout.blocks[0]!, { level: '@prof' })).toBeUndefined();

    const circle = statblockLookup(template, { from_a: '@a', from_b: '@b' });
    expect(circle('a')).toBeUndefined();
    expect(circle('b')).toBeUndefined();
    expect(fillReferences('1 + @a', circle)).toMatchObject({ text: '1 + @a', unresolved: ['a'] });
  });

  it('says what the worked-out value read, so a check of what a player may see counts it', () => {
    const answer = tracedStatblockLookup(TEMPLATE, { level: 5 })('prof');
    expect(answer.value).toBe('+3');
    expect(keysRead(answer.trace)).toContain('level');
  });
});
