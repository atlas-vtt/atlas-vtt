import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrintedPlace } from '../../src/bookSchema/schemaTypes';
import type { Said } from '../../src/ownSchema/bookCorrection';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { boxesOf } from '../../src/scanJob/book/ground';
import { regionOf } from '../../src/scanJob/fieldRegions';
import { makeTextBook } from '../fixtures/pdf/makeTextBook';
import { fiveEBook } from '../scanJob/textBooks';
import { boxAll, drawnBook } from './flowSupport';
import { boxAround, openedBook, type OwnBook } from './ownBookSupport';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const COUNT = 6;

/** Eight statblocks, the later four of which call their hit points by a word of the book's own. */
function twoWordsBook(): ReturnType<typeof makeTextBook> {
  const black = { r: 0, g: 0, b: 0 };
  return makeTextBook({ fonts: { name: 'Fenwick-SemiBold', body: 'Fenwick-Regular', label: 'Fenwick-Bold' }, nameSize: 15, bodySize: 9, nameColour: black }, ['Reed Hag', 'Ash Crow', 'Mire Ox', 'Glass Eel', 'Fen Wolf', 'Salt Imp', 'Bog Ram', 'Dusk Owl'].map((name, n) => ({
    name,
    lines: [{ label: n < 4 ? 'HP' : 'Sap', text: `${n < 4 ? 20 + n : 30 + n}` }, { label: 'Speed', text: `${30 + n} ft.` }, { label: 'Senses', text: `Smell ${40 + n} ft.` }, { label: 'Bite.', text: `It bites for ${n + 2} damage.` }],
  })));
}

async function book(): Promise<OwnBook> {
  return (await drawnBook(COUNT)).own;
}

/** Where the words of the value under `key` stand, or the share of them from `from` to `to`. */
function placeOf(statblock: DraftStatblock, key: string, from = 0, to = 1): PrintedPlace {
  const [rect] = regionOf(statblock, key) ?? [];
  if (!rect) throw new Error(`Nothing was read under "${key}".`);
  const wide = rect[2] - rect[0];
  return { page: statblock.page, rects: [[rect[0] + from * wide, rect[1], rect[0] + to * wide, rect[3]]] };
}

/** `correction` said of the statblock, and the book read through it. */
async function say(own: OwnBook, statblock: DraftStatblock, correction: Said): Promise<void> {
  const { step } = own.extraction.store.getState().teach.state;
  await own.extraction.teacher?.correct({ statblock: boxesOf(statblock), correction });
  await vi.waitFor(() => expect(own.extraction.store.getState().teach.state).toMatchObject({ step: step + 1, phase: { kind: expect.not.stringMatching('reading') as string } }));
}

const at = (own: OwnBook, index: number): DraftStatblock => {
  const statblock = own.draft().statblocks[index];
  if (!statblock) throw new Error(`The book has no statblock ${index}.`);
  return statblock;
};
const all = (own: OwnBook, key: string): unknown[] => own.draft().statblocks.map(({ fields }) => fields[key]);

describe('words of the page said to be something', () => {
  it("gives every statblock its own armour once one is pointed at, and tells which changed", async () => {
    const own = await book();
    expect(all(own, 'ac')).toEqual(Array.from({ length: COUNT }, () => undefined));
    const first = at(own, 0);
    // "11" of "11 Initiative +0 (10)".
    await say(own, first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    expect(all(own, 'ac')).toEqual([11, 12, 13, 14, 15, 16]);
    const { result } = own.extraction.store.getState().teach;
    expect(result && 'correction' in result && [result.changed.length, result.unseen.includes(first.id)]).toEqual([COUNT, false]);
    expect(own.draft().statblocks.flatMap(({ doubts }) => doubts.map(({ flag }) => flag)).filter((flag) => flag.startsWith('token'))).toEqual([]);
  });

  it('is one step back and forth in the history', async () => {
    const own = await book();
    const first = at(own, 0);
    const before = own.draft().statblocks.map(({ fields }) => fields);
    const { schema } = own.draft();
    await say(own, first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    own.extraction.history.undo();
    await own.read();
    expect(own.draft().statblocks.map(({ fields }) => fields)).toEqual(before);
    // The label of a value taken back is no line of the sheet any more.
    expect(own.draft().schema?.templates).toEqual(schema?.templates);
    own.extraction.history.redo();
    expect(all(own, 'ac')).toEqual([11, 12, 13, 14, 15, 16]);
  });

  it('keeps the values the user typed where the reading laid over them says otherwise', async () => {
    const own = await book();
    const second = at(own, 1);
    own.extraction.book.edit({ type: 'setField', id: second.id, key: 'ac', value: 30 });
    const first = at(own, 0);
    await say(own, first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    expect(all(own, 'ac')).toEqual([11, 30, 13, 14, 15, 16]);
  });

  it('keeps the hit points of the statblocks that name them otherwise', async () => {
    const { bytes, drawn } = await twoWordsBook();
    const own = await openedBook(bytes);
    for (const each of drawn) for (const part of boxAround(each).parts) own.extraction.frames.box(part);
    await vi.waitFor(() => expect(own.draft().statblocks.map(({ fields }) => fields.name)).toEqual(drawn.map(({ name }) => name)));
    await own.read();
    expect(all(own, 'hp')).toEqual([20, 21, 22, 23, undefined, undefined, undefined, undefined]);
    const fifth = at(own, 4);
    const [key] = Object.entries(fifth.fields).find(([, value]) => value === 34 || value === '34') ?? [];
    await say(own, fifth, { kind: 'role', role: 'hit-points', at: placeOf(fifth, key ?? '') });
    expect(all(own, 'hp')).toEqual([20, 21, 22, 23, 34, 35, 36, 37]);
  });

  it('stays taught when the book is opened again', async () => {
    const { bytes, drawn } = await fiveEBook(0, COUNT);
    const own = await openedBook(bytes);
    await boxAll(own, drawn);
    const first = at(own, 0);
    await say(own, first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    const draft = own.draft();
    await own.extraction.dispose();
    const again = await openedBook(bytes, { draft, disk: own.disk });
    await vi.waitFor(() => expect(again.extraction.teacher?.taught?.corrections).toHaveLength(1));
    expect(all(again, 'ac')).toEqual([11, 12, 13, 14, 15, 16]);
  });

  it('gives the templates and keys of the book the names they had: notes name them', async () => {
    const own = await book();
    const before = own.draft().schema;
    const first = at(own, 0);
    await say(own, first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    const after = own.draft().schema;
    expect(after?.templates.map(({ id }) => id)).toEqual(before?.templates.map(({ id }) => id));
    expect(after?.keys).toEqual(expect.objectContaining(before?.keys ?? {}));
  });

  it('sets a stretch as printed in its statblock alone, the token keeping its numbers, and one step back undoes it', async () => {
    const { bytes, drawn } = await twoWordsBook();
    const own = await openedBook(bytes);
    for (const each of drawn) for (const part of boxAround(each).parts) own.extraction.frames.box(part);
    await vi.waitFor(() => expect(own.draft().statblocks.map(({ fields }) => fields.name)).toEqual(drawn.map(({ name }) => name)));
    await own.read();
    const before = own.draft().statblocks.map(({ fields }) => fields);
    const first = at(own, 0);
    const [whole] = boxesOf(first).parts;
    if (!whole) throw new Error('The statblock has no frame.');
    await say(own, first, { kind: 'printed', at: { page: whole.page, rects: [whole.rect] } });
    const { fields } = at(own, 0);
    expect(fields).toMatchObject({ name: 'Reed Hag', hp: 20 });
    expect(Object.values(fields)).toContain('HP 20\nSpeed 30 ft.\nSenses Smell 40 ft.\nBite. It bites for 2 damage.');
    expect(own.draft().statblocks.slice(1).map((statblock) => statblock.fields)).toEqual(before.slice(1));
    own.extraction.history.undo();
    await own.read();
    expect(own.draft().statblocks.map((statblock) => statblock.fields)).toEqual(before);
  });
});
