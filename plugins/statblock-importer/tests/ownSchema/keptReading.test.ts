import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { StatblockTemplate, TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { isKeptId, readsAlike, withKeptSheets } from '../../src/ownSchema/keptSheets';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { withSaid } from '../../src/scanJob/book/keptReading';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { makeTextBook, type DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { makeExtraction, settled, type MadeExtraction } from '../scanJob/scanJobFixtures';
import { textPages } from '../scanJob/textBooks';
import { acts, at, go, keyOf, placeOf, read } from './flowSupport';
import { boxAround, readerOver, type OwnBook } from './ownBookSupport';

/** A statblock the user has worked on, ticked or imported stays as it was read when others are taught. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

interface Book { readonly own: MadeExtraction; readonly drawn: readonly DrawnStatblock[]; readonly named: (name: string) => DraftStatblock; readonly box: (which: number) => Promise<void> }

/** A book of four, three of them boxed, whose fourth box has the reader cut the claws of every statblock in two, as one box may teach it. */
async function openBook(): Promise<Book> {
  const black = { r: 0, g: 0, b: 0 };
  const { bytes, drawn } = await makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: black }, ['Fen Stalker', 'Bog Hound', 'Ash Beetle', 'Mire Toad'].map((name, n) => ({ name, lines: [{ label: 'Vigour', text: `${15 + n}` }, { label: 'Shell', text: `${12 + n}` }, { label: 'Claws', text: `deal ${n + 2} and hold the prey` }] })));
  const { pages, info } = await textPages(bytes);
  const reader = readerOver(pages);
  const own = makeExtraction([], info.pageCount, { text: { ...reader, teach: async (...asked) => {
    const reply = await reader.teach(...asked);
    if (asked[1].boxes.length < 4) return reply;
    const cut = (fields: ReadStatblock['fields']): ReadStatblock['fields'] => ({ ...fields, claws: String(fields.claws).replace(' and hold the prey', '') });
    return { ...reply, read: { ...reply.read, statblocks: reply.read.statblocks.map((statblock) => ({ ...statblock, fields: cut(statblock.fields), ...(statblock.before ? { before: cut(statblock.before) } : {}) })) } };
  } } });
  own.extraction.goOn();
  await settled(own.extraction, ({ draft }) => draft !== null);
  await read(own);
  const named = (name: string): DraftStatblock => {
    const found = own.extraction.store.getState().draft?.statblocks.find(({ fields }) => fields.name === name);
    if (!found) throw new Error(`No statblock is named "${name}".`);
    return found;
  };
  const box = async (which: number): Promise<void> => {
    own.extraction.frames.box(at(boxAround(at(drawn, which)).parts, 0));
    await read(own);
  };
  for (const which of [0, 1, 2]) await box(which);
  return { own, drawn, named, box };
}

/** Its box ticked it; the user takes the tick away and sets it again. */
const toggled = ({ own }: Book, { id }: DraftStatblock): void => {
  for (let press = 0; press < 2; press++) own.extraction.book.edit({ type: 'toggle', id });
};

describe('a statblock the user ticked', () => {
  it('stays as it was read when another is boxed, says that it would be read otherwise, and is read so once they ask', async () => {
    const book = await openBook();
    toggled(book, book.named('Bog Hound'));
    const [ticked, open] = [book.named('Bog Hound'), book.named('Ash Beetle')];
    await book.box(3);
    expect(book.named('Bog Hound')).toEqual({ ...ticked, otherwise: true });
    expect(book.named('Ash Beetle').fields).toEqual({ ...open.fields, claws: 'deal 4' });
    book.own.extraction.teacher?.readAnew(ticked.id);
    await read(book.own);
    expect(book.named('Bog Hound')).toEqual({ ...ticked, read: { ...ticked.read, claws: 'deal 3' }, fields: { ...ticked.fields, claws: 'deal 3' } });
    const flow = book.own as unknown as OwnBook;
    await go(flow, 'undo');
    expect(book.named('Bog Hound')).toEqual({ ...ticked, otherwise: true });
    await go(flow, 'undo');
    expect([book.named('Bog Hound'), book.named('Ash Beetle').fields]).toEqual([ticked, open.fields]);
    await go(flow, 'redo', 2);
    expect(book.named('Bog Hound').fields.claws).toBe('deal 3');
  });

  it('takes the number a word said elsewhere gives it, and nothing else that is read otherwise by now', async () => {
    const book = await openBook();
    toggled(book, book.named('Bog Hound'));
    await book.box(3);
    const ticked = book.named('Bog Hound');
    const first = book.named('Fen Stalker');
    acts(book.own).said(first, { kind: 'role', role: 'hit-points', at: placeOf(first, keyOf(first, '15')) });
    await read(book.own);
    expect(book.named('Bog Hound').fields).toEqual({ ...ticked.fields, hp: 16 });
    const { draft } = book.own.extraction.store.getState();
    expect(draft?.through).toHaveLength(1);
    expect(draft && parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256)).toEqual(draft);
    await go(book.own as unknown as OwnBook, 'undo');
    expect(book.named('Bog Hound')).toEqual(ticked);
  });

  it('is read as every other while it is only boxed', async () => {
    const book = await openBook();
    expect(book.named('Fen Stalker')).toMatchObject({ boxed: true, included: true });
    await book.box(3);
    expect(book.named('Fen Stalker').fields.claws).toBe('deal 2');
  });
});

describe('what a word changes in a reading that is kept', () => {
  const was = { id: 's', read: { hp: 7, speed: '30 ft.', bite: 'Hits.' }, fields: { hp: 7, speed: '45 ft.', bite: 'Hits.' }, doubts: [], regions: { hp: [[0, 0, 1, 1]], speed: [[0, 2, 1, 3]] }, accepted: [] } as unknown as DraftStatblock;
  const now = (before: ReadStatblock['fields'], fields: ReadStatblock['fields']): ReadStatblock => ({ id: 's', page: 0, rect: [0, 0, 9, 9], doubts: [], regions: { ac: [[5, 5, 6, 6]], hp: [[7, 7, 8, 8]] }, before, fields });

  it('is that value alone, with its place, though the rest is read otherwise', () => {
    const said = withSaid(was, now({ hp: 7, bite: 'Hits' }, { hp: 7, bite: 'Hits', ac: 12 }));
    expect(said).toMatchObject({ read: { hp: 7, speed: '30 ft.', bite: 'Hits.', ac: 12 }, fields: { hp: 7, speed: '45 ft.', bite: 'Hits.', ac: 12 }, regions: { hp: [[0, 0, 1, 1]], speed: [[0, 2, 1, 3]], ac: [[5, 5, 6, 6]] } });
  });

  it('is nothing where it changes nothing of it, and is not known where it holds that value otherwise, or nothing says what was read before', () => {
    expect(withSaid(was, now({ hp: 9 }, { hp: 9 }))).toBe(was);
    expect(withSaid(was, now({ hp: 9 }, { hp: 8 }))?.fields).toEqual({ hp: 8, speed: '45 ft.', bite: 'Hits.' });
    expect(withSaid(was, now({ bite: 'Hits' }, { bite: 'Hits twice' }))).toBeNull();
    expect(withSaid(was, { ...now({}, {}), before: undefined } as unknown as ReadStatblock)).toBeNull();
  });
});

describe('the sheet of a reading that is kept', () => {
  const template = (...keys: readonly string[]): StatblockTemplate => ({
    format: 'atlas-statblock-template', version: 1, id: 'beasts-aaaaaa', fields: keys.map((key) => ({ key, label: key, type: 'text' })),
    layout: { maxColumns: 2, blocks: keys.map((key): TemplateBlock => ({ id: `b-${key}`, type: 'stat', field: key, look: 'run-in' })) },
  }) as unknown as StatblockTemplate;
  const kept = (changed: readonly string[], ...keys: readonly string[]) => ({ id: 's', templateId: 'beasts-aaaaaa', fields: Object.fromEntries(keys.map((key) => [key, `the ${key}`])), changed, from: 'beasts-aaaaaa' });

  it('is the book\u2019s of now where that shows it alike, whatever lines others have on it', () => {
    const now = [template('speed', 'lair', 'bite')];
    expect(withKeptSheets(now, [template('speed', 'bite')], [kept([], 'speed', 'bite')])).toEqual({ templates: now, moved: new Map() });
  });

  it('is one of its own where the book\u2019s would show it in another order, or not all of it, with a line for what was said since', () => {
    for (const now of [template('bite', 'speed', 'ac'), template('speed', 'ac')]) {
      const { templates, moved } = withKeptSheets([now], [template('speed', 'bite')], [kept(['ac'], 'speed', 'bite', 'ac')]);
      const own = templates.find(({ id }) => id === moved.get('s'));
      expect([templates[0], isKeptId(own?.id ?? ''), isKeptId(now.id)]).toEqual([now, true, false]);
      expect(own?.fields.map(({ key }) => key)).toEqual(['speed', 'bite', 'ac']);
    }
  });

  it('is told apart from one that says the same on other lines', () => {
    const fields = { speed: 'the speed', bite: 'the bite' };
    expect(readsAlike({ template: template('speed', 'bite'), fields }, { template: template('speed', 'bite'), fields: { ...fields } })).toBe(true);
    expect(readsAlike({ template: template('speed', 'bite'), fields }, { template: template('speed', 'bite'), fields: { ...fields, bite: 'the' } })).toBe(false);
  });
});
