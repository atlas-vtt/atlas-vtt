import { describe, expect, it } from 'vitest';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { SchemaBlock, SchemaItem } from '../../src/bookSchema/schemaTypes';
import { writtenAlike } from '../../src/ownSchema/doubledFrames';
import { withFittingTypes, withSigns, withUsualHeadings } from '../../src/ownSchema/fittingValues';
import { withStableIds } from '../../src/ownSchema/stableTemplates';
import { asAtlasFile, printedKeys } from '../../src/ownSchema/tokenFields';
import { editedOver } from '../../src/scanJob/book/editedOver';

const template = (id: string, fields: readonly TemplateField[], blocks: readonly TemplateBlock[] = []): StatblockTemplate => ({ id, name: 'Reed Book', fields, layout: { blocks } }) as unknown as StatblockTemplate;
const text = (key: string): TemplateField => ({ key, label: key, type: 'text' });

describe('values as Atlas draws them right', () => {
  it('sign the numbers of a table the book prints with a plus, and leave those of a table of scores', () => {
    const made = template('t', [], [{ id: 'a', type: 'scores', field: 'saves', display: 'signed' }, { id: 'b', type: 'scores', field: 'stats' }] as unknown as TemplateBlock[]);
    expect(withSigns({ saves: [4, -1, null], stats: [14, 9] }, made)).toEqual({ saves: ['+4', '-1', null], stats: [14, 9] });
  });

  it('hold a line as text where one statblock prints more than a number on it', () => {
    const fields: TemplateField[] = [{ key: 'ward', label: 'Ward', type: 'number' }, { key: 'nerve', label: 'Nerve', type: 'number' }];
    expect(withFittingTypes(template('t', fields), [{ ward: 3, nerve: 4 }, { ward: '3 (shield)', nerve: 5 }]).fields.map(({ type }) => type)).toEqual(['text', 'number']);
  });

  it('have no heading at the foot of the sheet that few statblocks print', () => {
    const blocks = [{ id: 'a', type: 'heading', text: 'Actions' }, { id: 'b', type: 'text', field: 'bite' }, { id: 'c', type: 'heading', text: 'Tactics' }, { id: 'd', type: 'heading', text: 'Of the north' }] as unknown as TemplateBlock[];
    const printed = [new Set(['Tactics']), new Set(['Tactics', 'Of the north']), new Set<string>()];
    expect(withUsualHeadings(template('t', [], blocks), printed).layout.blocks.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  });
});

describe('the template of a kind', () => {
  it('keeps its id by the fields it shares, whatever order the kinds come in, and a new kind gets a new one', () => {
    const [beast, spell] = [template('beast-1', ['name', 'bite', 'speed'].map(text)), template('ward-1', ['name', 'ring', 'glow'].map(text))];
    const now = [template('', ['name', 'ring', 'glow', 'hum'].map(text)), template('', ['name', 'sail', 'keel'].map(text)), template('', ['name', 'bite', 'speed'].map(text))];
    const ids = withStableIds('Reed Book', now, [beast, spell], () => 0.5).map(({ id }) => id);
    expect([ids[0], ids[2]]).toEqual(['ward-1', 'beast-1']);
    expect(['ward-1', 'beast-1', '']).not.toContain(ids[1]);
  });

  it('draws a line only where the statblock prints it, a heading with the line it stands over, and offers no row to add', () => {
    const blocks = [{ id: 'h', type: 'heading', text: 'Actions' }, { id: 'b', type: 'text', field: 'bite' }] as unknown as TemplateBlock[];
    const file = asAtlasFile(template('t', [text('bite'), { key: 'stats', label: '', type: 'scores' }], blocks)) as { readonly layout: { readonly blocks: readonly unknown[] }; readonly fields: readonly unknown[] };
    const shown = { field: 'bite', is: 'present' };
    expect(file.layout.blocks).toEqual([expect.objectContaining({ id: 'h', showWhen: shown }), expect.objectContaining({ id: 'b', showWhen: shown })]);
    expect(file.fields[1]).toMatchObject({ addRows: false, addColumns: false });
  });

  it("moves printed lines off the keys Atlas has a use of its own for, onto free ones, and keeps the others", () => {
    const keys = { 'Hit Points': 'hit_points', HP: 'hp', Taken: 'hp_printed', Speed: 'speed' };
    expect(printedKeys(keys)).toEqual({ 'Hit Points': 'hit_points_printed', HP: 'hp_printed_2', Taken: 'hp_printed', Speed: 'speed' });
    const free = { Speed: 'speed' };
    expect(printedKeys(free)).toBe(free);
  });
});

describe('a frame drawn over two statblocks', () => {
  const item = (label: string): SchemaItem => ({ kind: 'value', property: label, label, value: '3', places: [] }) as unknown as SchemaItem;
  const block = (...labels: string[]): SchemaBlock => ({ items: labels.map(item) }) as unknown as SchemaBlock;
  const single = block('HP', 'Speed', 'Senses');

  it('is written apart from the others, whose labels it would make lists of', () => {
    const doubled = block('HP', 'Speed', 'Senses', 'HP', 'Speed', 'Senses');
    expect(writtenAlike([single, doubled, single])).toEqual([[0, 2], [1]]);
    expect(writtenAlike([single, block('HP', 'Speed', 'Trait', 'Trait')])).toEqual([[0, 1]]);
  });
});

describe("the user's edits over a new reading", () => {
  const bite = { name: 'Bite', desc: '3 damage' };
  const claw = { name: 'Claw', desc: '5 damage' };

  it('keep the entry changed by hand and take the others as read now', () => {
    const mine = { name: 'Bite', desc: '9 damage' };
    const read = { traits: [bite, claw], hp: 7, speed: '20 ft.' };
    expect(editedOver({ read, fields: { ...read, traits: [mine, claw], hp: 12 } }, { traits: [bite, { name: 'Claw', desc: '5 damage and a push' }], hp: 8, speed: '30 ft.' }))
      .toEqual({ traits: [mine, { name: 'Claw', desc: '5 damage and a push' }], hp: 12, speed: '30 ft.' });
  });

  it('keep the list as the user has it where the entry they changed is read otherwise now, and what they emptied empty', () => {
    const mine = [{ name: 'Bite', desc: '9 damage' }, claw];
    const read = { traits: [bite, claw], hp: 7 };
    expect(editedOver({ read, fields: { traits: mine } }, { traits: [{ name: 'Bite', desc: '4 damage' }, claw], hp: 7 })).toEqual({ traits: mine });
  });
});
