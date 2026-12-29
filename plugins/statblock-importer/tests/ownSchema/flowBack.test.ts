import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import { heldOf } from '../../src/scanJob/book/ownWork';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import { fiveEBook, textPages } from '../scanJob/textBooks';
import { acts, at, boxedBook, boxOver, foundBook, go, names, placeOf, read, statblock } from './flowSupport';
import { boxAround, readerOver } from './ownBookSupport';

/** The way back through a book gives what the user had done, and nothing they had not. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a statblock removed', () => {
  it('goes, comes back with all that was read of it, and goes again, though it was never boxed', async () => {
    const { own } = await foundBook();
    const before = own.draft().statblocks;
    own.extraction.frames.remove(statblock(own, 2).id);
    await read(own);
    const gone = names(own);
    expect(gone).toHaveLength(5);
    await go(own, 'undo');
    expect(own.draft().statblocks).toEqual(before);
    await go(own, 'redo');
    expect(names(own)).toEqual(gone);
  });

  it('stays away when a box drawn over it since is taken back', async () => {
    const { own, drawn } = await foundBook();
    own.extraction.frames.box(at(boxAround(at(drawn, 4)).parts, 0));
    await read(own);
    own.extraction.frames.remove(own.named(at(drawn, 1).name).id);
    await read(own);
    const without = names(own);
    own.extraction.frames.box(...boxOver(at(drawn, 0), at(drawn, 1)));
    await read(own);
    expect(names(own)).toContain(at(drawn, 1).name);
    await go(own, 'undo');
    expect(names(own)).toEqual(without);
  });

  it('stays away though the box it was drawn by runs over two columns, and only its neighbour is found again', async () => {
    const { own, drawn } = await foundBook(8);
    const left = at(drawn, 0);
    const right = at(drawn.filter((each) => each.page === left.page && each.box[0] > left.box[2]), 0);
    const id = own.extraction.frames.box(...boxOver(left, right));
    await read(own);
    own.extraction.frames.remove(id ?? '');
    await read(own);
    expect([names(own).includes(left.name), names(own).includes(right.name), own.extraction.teacher?.taught?.boxes]).toEqual([false, true, []]);
  });

  it('takes its box out of what is taught, though the box ran over two and the statblock was framed alone', async () => {
    const { own, drawn } = await foundBook();
    const id = own.extraction.frames.box(...boxOver(at(drawn, 0), at(drawn, 1)));
    await read(own);
    own.extraction.frames.remove(id ?? '');
    await read(own);
    expect([own.extraction.teacher?.taught?.boxes, names(own)]).toEqual([[], drawn.slice(1).map(({ name }) => name)]);
  });
});

describe('a frame', () => {
  it('drawn out over a neighbour nobody worked on, and all of it taken back and done again, gives the same statblocks', async () => {
    const { own, drawn } = await foundBook();
    const first = statblock(own, 0);
    own.extraction.book.edit({ type: 'setField', id: first.id, key: 'speed', value: '45 ft.' });
    own.extraction.frames.box(at(boxAround(at(drawn, 0)).parts, 0), first.regions?.name?.[0] ?? null);
    await read(own);
    const [x0, y0, x1] = first.rect;
    own.extraction.frames.adjust(first.id, 0, [x0, y0, x1, at(drawn, 1).box[1] + 25]);
    await read(own);
    const end = own.draft().statblocks.map(({ id, rect, fields }) => [id, rect, fields]);
    await go(own, 'undo', 3);
    await go(own, 'redo', 3);
    expect(own.draft().statblocks.map(({ id, rect, fields }) => [id, rect, fields])).toEqual(end);
  });

  it('stays the first one\'s where a box over two is followed by a box over each', async () => {
    const { own, drawn } = await foundBook();
    const id = own.extraction.frames.box(...boxOver(at(drawn, 0), at(drawn, 1)));
    await read(own);
    const { rect } = own.named(at(drawn, 0).name);
    own.extraction.frames.box(at(boxAround(at(drawn, 1)).parts, 0));
    await read(own);
    expect(own.draft().statblocks.find((each) => each.id === id)).toMatchObject({ rect, fields: { name: at(drawn, 0).name } });
  });

  it('stays the first one\'s where that one is boxed again below its name, and the second stands beside both', async () => {
    const { own, drawn } = await foundBook();
    const id = own.extraction.frames.box(...boxOver(at(drawn, 0), at(drawn, 1)));
    await read(own);
    const { page, box: [x0, y0, x1, y1] } = at(drawn, 0);
    const again = own.extraction.frames.box({ page, rect: [x0 - 3, y0 + 20, x1 + 3, y1 + 3] }, [x0, y0 + 21, x1, y0 + 30]);
    await read(own);
    expect(again).not.toBe(id);
    expect(own.draft().statblocks.find((each) => each.id === id)?.fields.name).toBe(at(drawn, 0).name);
    expect(names(own)).toContain(at(drawn, 1).name);
  });

  it('is fitted to its statblock by the reading, also where the user went on before that and goes back to then', async () => {
    const { own, drawn } = await foundBook(4);
    const { page, box: [x0, y0, x1, y1] } = at(drawn, 0);
    const id = own.extraction.frames.box({ page, rect: [x0 - 3, y0 - 3, x1 - 30, y1 - 40] }, [x0, y0, x0 + 80, y0 + 15]) ?? '';
    own.extraction.book.edit({ type: 'setField', id, key: 'speed', value: '45 ft.' });
    await read(own);
    const { rect } = own.named(at(drawn, 0).name);
    expect(rect[3]).toBeGreaterThan(y1 - 5);
    await go(own, 'undo');
    expect(own.draft().statblocks.find((each) => each.id === id)).toMatchObject({ rect, fields: { speed: '20 ft.' } });
  });

  it('drawn loosely over a statblock nobody worked on leaves it as it was, its id too, once it is taken back', async () => {
    const { own, drawn } = await foundBook(4);
    const before = own.draft().statblocks;
    const { page, box: [x0, y0, x1, y1] } = at(drawn, 0);
    own.extraction.frames.box({ page, rect: [x0 + 5, y0 + 20, x1 - 5, y1 - 10] }, [x0 + 5, y0 + 21, x0 + 120, y0 + 30]);
    await read(own);
    expect(own.draft().statblocks).toHaveLength(4);
    await go(own, 'undo');
    expect(own.draft().statblocks.map(({ id, fields }) => [id, fields])).toEqual(before.map(({ id, fields }) => [id, fields]));
  });
});

describe('a value', () => {
  it('typed on a line that a word said since took off the sheet has its line again when its statblock is brought back', async () => {
    const { own } = await boxedBook(['Fen Stalker', 'Bog Hound', 'Ash Beetle'], (n) => [{ label: 'Shell', text: `${12 + n}` }, { label: 'Speed', text: `${25 + n} ft.` }]);
    const lines = (): string[] => (own.draft().schema?.templates ?? []).flatMap(({ layout }) => flattenReadingOrder(layout.blocks).flatMap((block) => fieldsShownBy(block)));
    const { id } = own.named('Bog Hound');
    acts(own).edited(own.named('Bog Hound'), { ...own.named('Bog Hound').fields, speed: '9 ft.' });
    acts(own).said(own.named('Fen Stalker'), { kind: 'joined', at: placeOf(own.named('Fen Stalker'), 'speed') });
    await read(own);
    expect([own.named('Fen Stalker').fields.speed, lines().includes('speed')]).toEqual([undefined, true]);
    own.extraction.frames.remove(id);
    await read(own);
    expect(lines()).not.toContain('speed');
    await go(own, 'undo');
    expect([own.named('Bog Hound').fields.speed, lines().includes('speed')]).toEqual(['9 ft.', true]);
  });

  it('found empty by the user where nothing was read is no step: going back takes back the one before', async () => {
    const { own } = await foundBook(4);
    acts(own).typed(statblock(own, 0), 'hp', '88');
    acts(own).empty(statblock(own, 0), 'initiative');
    expect(own.draft().statblocks[0]?.fields).not.toHaveProperty('initiative');
    await go(own, 'undo');
    expect(own.draft().statblocks[0]?.fields.hp).toBe(7);
    await go(own, 'redo');
    expect(own.draft().statblocks[0]?.fields.hp).toBe(88);
  });

  it('cleared before the book was said to print none of it is cleared again once that word is taken back', async () => {
    const { own } = await foundBook(4);
    const { id } = statblock(own, 1);
    acts(own).empty(statblock(own, 1), 'hp');
    acts(own).said(statblock(own, 0), { kind: 'role', role: 'hit-points', at: null });
    await read(own);
    await go(own, 'undo');
    expect(own.draft().statblocks.map(({ fields }) => fields.hp)).toEqual([7, undefined, 9, 10]);
    expect(own.draft().statblocks[1]?.id).toBe(id);
  });
});

describe('a reading of the book', () => {
  /** A book of six open on the real reader, and how often it was read for what was taught. */
  async function counted(): Promise<{ readonly own: Awaited<ReturnType<typeof makeExtraction>>; readonly asked: () => number; readonly drawn: Awaited<ReturnType<typeof fiveEBook>>['drawn'] }> {
    const { bytes, drawn } = await fiveEBook(0, 6);
    const { pages, info } = await textPages(bytes);
    const reader = readerOver(pages);
    let times = 0;
    const own = makeExtraction([], info.pageCount, { text: { ...reader, teach: (...step) => { times++; return reader.teach(...step); } } });
    own.extraction.goOn();
    await settled(own.extraction, ({ draft }) => draft !== null);
    await read(own);
    return { own, asked: () => times, drawn };
  }

  it('is known for the steps gone back and forth between, and asked for anew where other statblocks hold work by now', async () => {
    const { own: { extraction }, asked, drawn } = await counted();
    const boxed = async (which: number): Promise<void> => {
      extraction.frames.box(at(boxAround(at(drawn, which)).parts, 0));
      await read({ extraction });
    };
    await boxed(0);
    await boxed(2);
    extraction.history.undo();
    await read({ extraction });
    expect(asked()).toBe(2);
    extraction.history.redo();
    await read({ extraction });
    expect(asked()).toBe(2);
    const second = at(extraction.store.getState().draft?.statblocks ?? [], 1);
    extraction.book.edit({ type: 'setField', id: second.id, key: 'speed', value: '99 ft.' });
    await boxed(4);
    expect(heldOf(extraction.store.getState().draft).map(({ id }) => id)).toContain(second.id);
    extraction.history.undo();
    await read({ extraction });
    expect(asked()).toBe(4);
    await extraction.dispose();
  });

  it('is made anew once a statblock it was told to keep in its frame is removed, and not for one it found itself', async () => {
    const { own: { extraction }, asked, drawn } = await counted();
    const removed = async (which: number): Promise<number> => {
      const before = asked();
      extraction.frames.remove(at((extraction.store.getState().draft?.statblocks ?? []).filter(({ fields }) => fields.name === at(drawn, which).name), 0).id);
      await read({ extraction });
      return asked() - before;
    };
    extraction.book.edit({ type: 'setField', id: at(extraction.store.getState().draft?.statblocks ?? [], 1).id, key: 'speed', value: '99 ft.' });
    extraction.frames.box(at(boxAround(at(drawn, 0)).parts, 0));
    await read({ extraction });
    expect([await removed(2), await removed(1)]).toEqual([0, 1]);
    await extraction.dispose();
  });

  it('is not kept for every step: each is as large as the book', async () => {
    const { own: { extraction }, asked, drawn } = await counted();
    const part = at(boxAround(at(drawn, 0)).parts, 0);
    const id = extraction.frames.box(part) ?? '';
    await read({ extraction });
    const [x0, y0, x1, y1] = part.rect;
    for (let step = 1; step <= 12; step++) {
      extraction.frames.adjust(id, 0, [x0, y0, x1, y1 + step]);
      await read({ extraction });
    }
    const before = asked();
    for (let step = 0; step < 12; step++) {
      extraction.history.undo();
      await read({ extraction });
    }
    expect(asked()).toBeGreaterThan(before + 6);
    await extraction.dispose();
  });
});

describe('a word on a token\'s number', () => {
  it('goes on for the whole book when the statblock it was said on is framed out over its two neighbours, which are then part of it', async () => {
    const { own } = await foundBook();
    const first = statblock(own, 0);
    acts(own).said(first, { kind: 'role', role: 'armour', at: placeOf(first, 'ac_printed', 0, 0.08) });
    await read(own);
    const [x0, y0, x1, y1] = statblock(own, 0).rect;
    own.extraction.frames.adjust(first.id, 0, [x0, y0, x1, y1 + 200]);
    await read(own);
    expect(own.draft().statblocks.map(({ fields }) => fields.ac)).toEqual([11, 14, 15, 16]);
  });
});
