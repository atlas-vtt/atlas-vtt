import { describe, expect, it } from 'vitest';
import type { StatblockTemplate, TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import type { OwnReading } from '../../src/ownSchema/bookSchemaRecord';
import { grafted } from '../../src/ownSchema/heldTemplates';
import { readBySchema, type OwnRead } from '../../src/ownSchema/readBySchema';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { baseProperties } from '../../src/scanJob/noteText';
import { BEASTS, beastPage, bold, noGlyphs, plain, printed } from '../bookSchema/printedPage';
import { bookPdf } from '../scanJob/scanFixtures';

/** A page of beasts of which the first alone prints a line "Lair". */
const { lines: set, frames } = beastPage(BEASTS);
const LINES = printed([...set.slice(0, 4), { x: 50, y: 104, runs: [bold('Lair'), plain('3 caves')] }, ...set.slice(4)]);
const OWN: OwnReading = { name: 'Bestiary', schema: null, labels: { 'hit-points': 'Hit points', armour: 'Armor', initiative: 'Initiative' }, pictured: false };

const read = (count: number, before: OwnRead | null = null): OwnRead => readBySchema(LINES, frames.slice(0, count), noGlyphs, { ...OWN, schema: before?.schema ?? null });
const opened = ({ statblocks, schema }: OwnRead): BookDraft => draftOf(bookPdf('a'.repeat(64), 'Bestiary.pdf', 1), statblocks, { templateId: null, createMode: 'new', folder: 'Bestiary' }, schema);
const readAgain = (draft: BookDraft, { statblocks, schema }: OwnRead): BookDraft => draftReducer(draft, { type: 'teach', statblocks, schema, template: null });

const templateOf = (draft: BookDraft, id: string | null): StatblockTemplate | undefined => draft.schema?.templates.find((template) => template.id === id);
/** The keys of `keys` the template draws no block for. */
const undrawn = (template: StatblockTemplate | undefined, keys: readonly string[]): string[] => {
  const drawn = new Set(flattenReadingOrder(template?.layout.blocks ?? []).flatMap((block) => fieldsShownBy(block)));
  return keys.filter((key) => !drawn.has(key) && !['name', 'hp', 'ac'].includes(key));
};

describe('a line the user said a token takes its number from', () => {
  it('leaves the sheets as they are but for the token\u2019s own line, though one statblock alone prints it', () => {
    const [first] = frames;
    const lair = LINES.find((line) => line.text.startsWith('Lair'));
    const said = lair?.spans[1]?.bbox;
    if (!first || !said) throw new Error('The page has no lair.');
    const without = readBySchema(LINES, frames, noGlyphs, OWN);
    const { schema, statblocks } = readBySchema(LINES, frames, noGlyphs, OWN, [{ frame: 0, correction: { kind: 'role', role: 'initiative', at: { page: 0, rects: [[said[0], said[1], said[0] + 5, said[3]]] } } }]);
    expect(statblocks.map(({ fields }) => fields)).toEqual(without.statblocks.map(({ fields }, at) => (at === 0 ? { ...fields, initiative: 3 } : fields)));
    expect(schema.templates.map(({ fields }) => fields.filter(({ key }) => key !== 'initiative'))).toEqual(without.schema.templates.map(({ fields }) => fields));
  });
});

describe('a book read again with more of its statblocks', () => {
  const alone = read(1);
  const [hound] = alone.statblocks;
  const values = hound?.fields ?? {};
  const lair = Object.keys(values).find((key) => values[key] === '3 caves') ?? '';
  const id = hound?.templateId ?? '';
  const own = opened(alone).statblocks[0]?.id ?? '';

  it('drops a line of its own that only one of them prints, where nothing was written with it', () => {
    const draft = readAgain(opened(alone), read(5, alone));
    expect([lair, templateOf(draft, id)?.fields.some((field) => field.key === lair)]).toEqual(['lair', false]);
  });

  it('keeps a field and a block, in its place, for every value a note already written holds', () => {
    const written = { of: { kind: 'note', id: own }, path: 'Bestiary/Marsh Hound.md', written: 'w', made: 'm', base: baseProperties(values, 'Marsh Hound', id) } as const;
    const template = templateOf(readAgain({ ...opened(alone), saved: [written] }, read(5, alone)), id);
    expect(undrawn(template, Object.keys(values))).toEqual([]);
    const order = (template?.layout.blocks ?? []).flatMap((block) => fieldsShownBy(block));
    expect(order.indexOf(lair)).toBe(order.indexOf('speed') + 1);
  });

  it('shows a value the user typed under a key the book has no line for any more', () => {
    const typed = draftReducer(opened(alone), { type: 'setField', id: own, key: lair, value: '4 caves' });
    const draft = readAgain(typed, read(5, alone));
    const [first] = draft.statblocks;
    expect(first?.fields[lair]).toBe('4 caves');
    expect(undrawn(templateOf(draft, first?.templateId ?? null), Object.keys(first?.fields ?? {}))).toEqual([]);
  });
});

describe('a row brought over from an earlier sheet', () => {
  const stat = (id: string, field: string): TemplateBlock => ({ id, type: 'stat', field, look: 'run-in' });
  const row: TemplateBlock = { id: 'row', type: 'row', blocks: [stat('a', 'ac'), stat('b', 'initiative')] };

  it('draws each value where a statblock has it, whichever of the others it lacks', () => {
    const [own] = grafted([stat('s', 'speed')], [row, stat('t', 'speed')], new Set(['ac', 'initiative']), () => 0.5).filter((block) => block.type === 'row');
    expect(own).toEqual({ ...row, blocks: [{ ...stat('a', 'ac'), showWhen: { field: 'ac', is: 'present' } }, { ...stat('b', 'initiative'), showWhen: { field: 'initiative', is: 'present' } }] });
  });
});
