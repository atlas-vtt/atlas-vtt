import { beforeAll, describe, expect, it, vi } from 'vitest';
import { flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { makeTextBook } from '../fixtures/pdf/makeTextBook';
import { textPages, fiveEBook } from '../scanJob/textBooks';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import { LateAnswers } from '../support/lateAnswers';
import { acts, at, boxedBook, foundBook, go, keyOf, placeOf, read, statblock, values } from './flowSupport';
import { boxAround, openedBook, readerOver, type OwnBook } from './ownBookSupport';

/** What the user says of the words of a book, and types beside them, in whatever order. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const changedBy = ({ extraction }: Pick<OwnBook, 'extraction'>): readonly string[] => {
  const { result } = extraction.store.getState().teach;
  if (!result || !('correction' in result)) throw new Error('Nothing is told of a word.');
  return result.changed;
};
const templateOf = (draft: BookDraft): NonNullable<BookDraft['schema']>['templates'][number] => at(draft.schema?.templates ?? [], 0);

describe('a book of two layouts, each with a word of its own for the hit points', () => {
  const NAMES = ['Reed Hag', 'Ash Crow', 'Mire Ox', 'Glass Eel', 'Fen Wolf', 'Salt Imp'];
  const twoLayouts = (): ReturnType<typeof boxedBook> => boxedBook(NAMES, (n) => [{ label: n < 3 ? 'Vitality' : 'Sap', text: `${20 + n}` }, { label: 'Shell', text: `${n + 5}` }, { label: 'Speed', text: `${30 + n} ft.` }, `Claw. Deals ${n + 2} damage.`]);

  it('has them in both once they are pointed at in one of each, and in the first alone once the second word is taken back', async () => {
    const { own } = await twoLayouts();
    for (const [which, printed] of [[0, '20'], [3, '23']] as const) {
      const on = statblock(own, which);
      acts(own).said(on, { kind: 'role', role: 'hit-points', at: placeOf(on, keyOf(on, printed)) });
      await read(own);
    }
    expect(values(own, 'hp')).toEqual([20, 21, 22, 23, 24, 25]);
    await go(own, 'undo');
    expect(values(own, 'hp')).toEqual([20, 21, 22, undefined, undefined, undefined]);
  });

  it('has none once the user says that it prints none', async () => {
    const { own } = await twoLayouts();
    const on = statblock(own, 0);
    acts(own).said(on, { kind: 'role', role: 'hit-points', at: placeOf(on, keyOf(on, '20')) });
    await read(own);
    acts(own).said(statblock(own, 4), { kind: 'role', role: 'hit-points', at: null });
    await read(own);
    expect([values(own, 'hp'), own.extraction.teacher?.taught?.corrections]).toMatchObject([NAMES.map(() => undefined), [{ correction: { at: null } }]]);
  });

  it('leaves the statblock a number was pointed at on that number when another is pointed at on one set alike', async () => {
    const { own } = await twoLayouts();
    const first = statblock(own, 0);
    acts(own).said(first, { kind: 'role', role: 'hit-points', at: placeOf(first, keyOf(first, '5')) });
    await read(own);
    expect(values(own, 'hp')).toEqual([5, 6, 7, 8, 9, 10]);
    const second = statblock(own, 1);
    acts(own).said(second, { kind: 'role', role: 'hit-points', at: placeOf(second, keyOf(second, '21')) });
    await read(own);
    expect(values(own, 'hp')).toEqual([5, 21, 22, 8, 9, 10]);
  });
});

describe('a word said of a statblock that was removed', () => {
  it('still holds for the others, though nothing of the book is found by itself without its box', async () => {
    const { bytes, drawn } = await makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: { r: 0, g: 0, b: 0 } }, ['Reed Hag', 'Ash Crow', 'Mire Ox'].map((name, n) => ({ name, lines: [{ label: 'Shell', text: `${n + 5}` }, { label: 'Speed', text: `${30 + n} ft.` }] })));
    const own = await openedBook(bytes);
    await read(own);
    const id = own.extraction.frames.box(at(boxAround(at(drawn, 0)).parts, 0)) ?? '';
    await read(own);
    const second = own.named('Ash Crow');
    acts(own).typed(second, 'speed', '9 ft.');
    const first = own.named('Reed Hag');
    acts(own).said(first, { kind: 'role', role: 'armour', at: placeOf(first, 'shell') });
    await read(own);
    own.extraction.frames.remove(id);
    await read(own);
    expect(own.draft().statblocks.map(({ fields }) => [fields.name, fields.ac, fields.speed])).toEqual([['Ash Crow', 6, '9 ft.']]);
  });
});

describe('a number typed for a token', () => {
  it('has a line on the sheet though the book prints none, and is the one statblock\'s that has it', async () => {
    const { own } = await foundBook(4);
    acts(own).typed(statblock(own, 1), 'initiative', '72');
    const template = templateOf(own.draft());
    expect(template.fields.filter(({ meaning }) => meaning === 'initiative').map(({ key }) => key)).toEqual(['initiative']);
    expect(flattenReadingOrder(template.layout.blocks).find((block) => block.type === 'stat' && block.field === 'initiative')?.showWhen).toEqual({ field: 'initiative', is: 'present' });
  });

  it('keeps its line, in the row of the others, when the book is said to print none: every block has an id of its own, and the draft is read back as it was', async () => {
    const { own } = await foundBook(4);
    acts(own).typed(statblock(own, 1), 'initiative', '72');
    for (const [role, from, to] of [['armour', 0, 0.08], ['initiative', 0.65, 0.85]] as const) {
      const on = statblock(own, 0);
      acts(own).said(on, { kind: 'role', role, at: placeOf(on, 'ac_printed', from, to) });
      await read(own);
    }
    acts(own).said(statblock(own, 0), { kind: 'role', role: 'initiative', at: null });
    await read(own);
    const draft = own.draft();
    expect(values(own, 'initiative')).toEqual([undefined, 72, undefined, undefined]);
    const { blocks } = templateOf(draft).layout;
    const rows = blocks.flatMap((block) => (block.type === 'row' ? [block.blocks.flatMap((each) => (each.type === 'stat' ? [each.field] : []))] : []));
    expect(rows.filter((row) => row.length > 0)).toEqual([['ac', 'initiative']]);
    const ids = flattenReadingOrder(blocks).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256)?.schema).toEqual(draft.schema);
  });
});

describe('what a word is told to have changed', () => {
  it('is not what the user typed on another statblock while the book was read for it', async () => {
    const { pages, info } = await textPages((await fiveEBook(0, 4)).bytes);
    const reader = readerOver(pages);
    const gate = new LateAnswers();
    const own = makeExtraction([], info.pageCount, { text: { ...reader, teach: async (...step) => await gate.give(() => reader.teach(...step)) } });
    own.extraction.goOn();
    await settled(own.extraction, ({ draft }) => draft !== null);
    await read(own);
    const [first, second] = own.extraction.store.getState().draft?.statblocks ?? [];
    if (!first || !second) throw new Error('The book has no statblocks.');
    const release = gate.hold();
    acts(own).said(first, { kind: 'name', at: placeOf(first, 'name') });
    acts(own).typed(second, 'hp', '999');
    release();
    await read(own);
    expect(changedBy(own)).toEqual([]);
    await own.extraction.dispose();
  });

  it('is not a value that was typed as the page has it', async () => {
    const { own } = await foundBook(4);
    acts(own).typed(statblock(own, 0), 'ac', '11');
    const first = statblock(own, 0);
    acts(own).said(first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    await read(own);
    expect([values(own, 'ac'), changedBy(own)]).toEqual([[11, 12, 13, 14], own.draft().statblocks.slice(1).map(({ id }) => id)]);
  });
});
