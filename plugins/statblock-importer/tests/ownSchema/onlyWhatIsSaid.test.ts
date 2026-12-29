import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { markOver, wordsInside } from '../../src/ui/scan/book/markWords';
import { firstLine, pageWords, pointedWords, type PageWord } from '../../src/ui/scan/book/pointWords';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import { fiveEBook, textPages } from '../scanJob/textBooks';
import { acts, at, boxedBook, go, placeOf, read, statblock } from './flowSupport';
import { readerOver, type OwnBook } from './ownBookSupport';

/** When a game master corrects something in a statblock, exactly that changes, and nothing else. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

interface Book {
  readonly own: Pick<OwnBook, 'extraction'>;
  readonly drawn: readonly DrawnStatblock[];
  readonly words: readonly PageWord[];
  readonly statblock: (which: number) => DraftStatblock;
  /** The next reading fails halfway. */
  readonly failNext: () => void;
}

/** A page of eight creatures of the same kind, two of them with a line the rest lack. */
async function openBook(): Promise<Book> {
  const { bytes, drawn } = await fiveEBook(2, 8);
  const { pages, info } = await textPages(bytes);
  const reader = readerOver(pages);
  let failing = false;
  const own = makeExtraction([], info.pageCount, { text: { ...reader, teach: async (...step) => {
    if (failing) {
      failing = false;
      await new Promise((resolve) => { setTimeout(resolve); });
      throw new Error('The worker is gone.');
    }
    return reader.teach(...step);
  } } });
  own.extraction.goOn();
  await settled(own.extraction, ({ draft }) => draft !== null);
  await read(own);
  const words = pageWords(await pages.worker.call({ method: 'scan-layer', page: 0 }) as readonly LayerLine[]);
  return { own, drawn, words, statblock: (which) => at(own.extraction.store.getState().draft?.statblocks ?? [], which), failNext: () => { failing = true; } };
}

const all = ({ own }: Book): readonly DraftStatblock[] => own.extraction.store.getState().draft?.statblocks ?? [];
const wordIn = (book: Book, which: number, is: (text: string) => boolean): PageWord => {
  const word = wordsInside(book.words, 0, book.statblock(which)).find(({ text }) => is(text));
  if (!word) throw new Error('The word is not in the statblock.');
  return word;
};

/** The line `text` stands on said to be as printed. */
async function asPrinted(book: Book, which: number, text: string): Promise<void> {
  const own = book.statblock(which);
  const { line } = wordIn(book, which, (each) => each.includes(text));
  const rects = wordsInside(book.words, 0, own).filter((word) => word.line === line).map(({ rect }) => rect);
  const mark = markOver(book.words, 0, own, [Math.min(...rects.map((rect) => rect[0])), Math.min(...rects.map((rect) => rect[1])), Math.max(...rects.map((rect) => rect[2])), Math.max(...rects.map((rect) => rect[3]))]);
  if (!mark) throw new Error('Nothing is marked.');
  acts(book.own).said(own, { kind: 'printed', at: { page: mark.page, rects: mark.rects } });
  await read(book.own);
}

describe('a line set as printed', () => {
  it('leaves the other statblock that prints that line as it was, values, doubts and sheet', async () => {
    const book = await openBook();
    const [other, sheets] = [book.statblock(0), book.own.extraction.store.getState().draft?.schema?.templates ?? []];
    expect(other.fields.gear).toBeDefined();
    await asPrinted(book, 1, 'Gear');
    expect(book.statblock(0)).toEqual(other);
    const now = book.own.extraction.store.getState().draft?.schema?.templates ?? [];
    expect(sheets.map(({ fields }) => fields).flat().filter((field) => !now.some(({ fields }) => fields.some((each) => JSON.stringify(each) === JSON.stringify(field))))).toEqual([]);
    expect(book.statblock(1).fields).not.toHaveProperty('gear');
  });

  it('leaves the number the user typed for the token of that very line', async () => {
    const book = await openBook();
    acts(book.own).typed(book.statblock(0), 'ac', '21');
    await asPrinted(book, 0, 'Initiative');
    expect(book.statblock(0).fields.ac).toBe(21);
  });

  it('leaves the entry the user wrote themselves where the stretch is another of the same list, and reads that one from the page again', async () => {
    const { own } = await boxedBook(['Fen Stalker', 'Bog Hound', 'Ash Beetle'], (n) => [{ label: 'Shell', text: `${12 + n}` }, { label: 'Claw attack.', text: `It deals ${n + 2} damage to whatever stands beside it, twice.` }, { label: 'Quiet step.', text: `It walks ${n + 5} yards without a sound, and is seldom seen.` }]);
    const first = statblock(own, 0);
    const [list = '', entries] = Object.entries(first.fields).find(([, value]) => Array.isArray(value)) ?? [];
    const mine = { name: 'Mine', desc: 'As I wrote it.' };
    acts(own).edited(first, { ...first.fields, [list]: [mine, { name: 'Gone', desc: 'By the stretch.' }] });
    acts(own).said(statblock(own, 0), { kind: 'printed', at: placeOf(first, `${list}.1`) });
    await read(own);
    expect(entries).toHaveLength(2);
    expect(statblock(own, 0).fields[list]).toEqual([mine, expect.objectContaining({ desc: expect.stringContaining('Quiet step. It walks 5 yards') as string })]);
  });

  it('goes with its statblock: once that one is removed, nothing is as printed', async () => {
    const book = await openBook();
    const others = all(book).filter((_, which) => which !== 1).map(({ fields }) => fields);
    await asPrinted(book, 1, 'Gear');
    book.own.extraction.frames.remove(book.statblock(1).id);
    await read(book.own);
    expect(all(book).map(({ fields }) => fields)).toEqual(others);
  });
});

it('gives a token its second number without taking the first from any statblock', async () => {
  const book = await openBook();
  const point = async (which: number, key: string, word: PageWord): Promise<void> => {
    acts(book.own).pointed(book.statblock(which), key, pointedWords(book.words, 0, word.rect));
    await read(book.own);
  };
  await point(0, 'initiative', wordIn(book, 0, (text) => text === '+0'));
  expect(all(book).map(({ fields }) => fields.ac)).toEqual([11, 12, 13, 14, 15, 16, 17, 18]);
  await point(1, 'ac', wordIn(book, 1, (text) => text.startsWith('(')));
  expect(all(book).map(({ fields }) => fields.ac)).toEqual([11, 11, 13, 14, 15, 16, 17, 18]);
  expect(all(book).map(({ fields }) => fields.initiative)).toEqual(['+0', '+1', '+2', '+3', '+4', '+5', '+6', '+7']);
});

describe('an edge of a frame', () => {
  const texts = (statblock: DraftStatblock): string => JSON.stringify(statblock.fields);

  it('stays where the user set it further in, and what stands outside is read no more', async () => {
    const book = await openBook();
    const { id, rect: [x0, y0, x1, y1] } = book.statblock(0);
    const last = wordsInside(book.words, 0, book.statblock(0)).at(-1);
    if (!last) throw new Error('The statblock is empty.');
    const set: Rect = [x0, y0, x1, last.rect[1] - 1];
    expect(texts(book.statblock(0))).toContain(last.text);
    book.own.extraction.frames.adjust(id, 0, set);
    await read(book.own);
    expect([book.statblock(0).rect, texts(book.statblock(0)).includes(last.text)]).toEqual([set, false]);
    book.own.extraction.frames.adjust(id, 0, [x0, y0, x1, y1]);
    await read(book.own);
    expect(texts(book.statblock(0))).toContain(last.text);
  });

  it('stays where the user set it further out, over a neighbour, whatever is boxed after', async () => {
    const book = await openBook();
    const { id, rect: [x0, y0, x1] } = book.statblock(0);
    const second = at(book.drawn, 1);
    const set: Rect = [x0, y0, x1, second.box[1] + 25];
    book.own.extraction.frames.adjust(id, 0, set);
    await read(book.own);
    expect([book.statblock(0).rect, texts(book.statblock(0)).includes(second.name)]).toEqual([set, true]);
    const { page, box } = at(book.drawn, 5);
    book.own.extraction.frames.box({ page, rect: box }, firstLine(book.words, box));
    await read(book.own);
    expect([book.statblock(0).id, book.statblock(0).rect, texts(book.statblock(0)).includes(second.name)]).toEqual([id, set, true]);
    await go({ extraction: book.own.extraction } as OwnBook, 'undo', 2);
    expect(all(book)).toHaveLength(8);
  });
});

describe('a reading that fails', () => {
  const shown = (book: Book): unknown => {
    const { draft, teach } = book.own.extraction.store.getState();
    return { statblocks: draft?.statblocks, schema: draft?.schema, corrections: teach.corrections, boxes: book.own.extraction.teacher?.taught?.boxes };
  };
  const phase = (book: Book): string => book.own.extraction.store.getState().teach.state.phase.kind;
  const boxed = (book: Book, which: number, right = 0): string | null => {
    const { page, box: [x0, y0, x1, y1] } = at(book.drawn, which);
    const box: Rect = [x0 - 2, y0 - 2, x1 + 2 + right, y1 + 2];
    return book.own.extraction.frames.box({ page, rect: box }, firstLine(book.words, box));
  };

  it('leaves a statblock boxed anew as it was, and says so', async () => {
    const book = await openBook();
    boxed(book, 1, 270);
    await read(book.own);
    const before = shown(book);
    book.failNext();
    boxed(book, 1);
    expect(shown(book)).not.toEqual(before);
    await read(book.own);
    expect([phase(book), shown(book)]).toEqual(['failed', before]);
    boxed(book, 1);
    await read(book.own);
    expect(phase(book)).not.toBe('failed');
    expect(shown(book)).not.toEqual(before);
  });

  it('leaves everything as it was before a step back or forward, which can then be taken again', async () => {
    const book = await openBook();
    acts(book.own).pointed(book.statblock(0), 'initiative', pointedWords(book.words, 0, wordIn(book, 0, (text) => text === '+0').rect));
    await read(book.own);
    const [pointed, { history }] = [shown(book), book.own.extraction];
    // Another reading is needed for the way back: what the steps were read as is forgotten.
    boxed(book, 3);
    await read(book.own);
    const both = shown(book);
    acts(book.own).typed(book.statblock(5), 'hp', '99');
    for (const way of ['undo', 'undo'] as const) {
      history[way]();
      await read(book.own);
    }
    expect(shown(book)).toEqual(pointed);
    history.redo();
    await read(book.own);
    expect(shown(book)).toEqual(both);
    acts(book.own).typed(book.statblock(6), 'hp', '77');
    const last = shown(book);
    book.failNext();
    history.undo();
    boxed(book, 4);
    await read(book.own);
    expect([phase(book), (shown(book) as { statblocks: unknown }).statblocks]).toEqual(['failed', (both as { statblocks: unknown }).statblocks]);
    expect(last).not.toEqual(both);
  });

  it('keeps what was typed while the book was read, and that alone goes with the next step back', async () => {
    const book = await openBook();
    const before = shown(book);
    book.failNext();
    boxed(book, 3);
    acts(book.own).typed(book.statblock(6), 'hp', '77');
    acts(book.own).typed(book.statblock(7), 'hp', '66');
    book.own.extraction.history.undo();
    await read(book.own);
    expect([phase(book), book.statblock(6).fields.hp, book.statblock(7).fields.hp]).toEqual(['failed', 77, 14]);
    expect(book.own.extraction.teacher?.taught?.boxes).toEqual([]);
    book.own.extraction.history.undo();
    expect(shown(book)).toEqual(before);
    expect(book.own.extraction.history.undo()).toBeNull();
  });
});

describe('a name typed', () => {
  const lines = (n: number): string[] => [`Lurks in the reeds and waits, ${n + 3} at a time.`];
  const opened = () => boxedBook(['Traits of water', 'Bog Hound', 'Ash Beetle'], (n) => [{ label: 'Shell', text: `${12 + n}` }, ...lines(n)]);

  it('over words that are none puts those back where the page has them, in one step', async () => {
    const { own } = await opened();
    const others = own.draft().statblocks.slice(1);
    const first = statblock(own, 0);
    acts(own).edited(first, { ...first.fields, name: 'Red Salamander' });
    await read(own);
    const { fields } = statblock(own, 0);
    expect(fields).toMatchObject({ name: 'Red Salamander', shell: 12 });
    expect(Object.values(fields)).toContain('Traits of water');
    expect(own.draft().statblocks.slice(1)).toEqual(others);
    await go(own, 'undo');
    expect(statblock(own, 0).fields).toEqual(first.fields);
  });

  it('over one that was misread mends it, and nothing is put back', async () => {
    const { own } = await opened();
    const first = statblock(own, 1);
    acts(own).edited(first, { ...first.fields, name: 'Bog Hounds' });
    await read(own);
    expect(statblock(own, 1).fields).toEqual({ ...first.fields, name: 'Bog Hounds' });
    expect(own.extraction.teacher?.taught?.corrections ?? []).toEqual([]);
  });
});
