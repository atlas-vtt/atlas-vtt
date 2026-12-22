import { parseGmMessage, type BookSharedMessage, type GmMessage } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOK_BURST, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { ANA, ANA_OWN, BEN, BRANNOCH, keptBooks, MIRA, openTable, traffic, type KeptBooks, type OpenTable } from './bookTableHarness.ts';
import { workspace } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';

vi.mock('obsidian', () => ({ Notice: class {}, normalizePath: (path: string) => path, requestUrl: () => Promise.resolve({ status: 201, json: null }), PluginSettingTab: class {}, Setting: class {}, Platform: { isDesktopApp: true, isMobile: false, isPhone: false } }));
// The GM's marks draw with PIXI over Atlas's canvas, which a table of books has no use for.
vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerDrags(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
const id = (count: number): string => count.toString(16).padStart(24, '0');
const PARTS = { t: 'book-parts', tiles: true, fog: true, bag: true, shared: true };
const note = (count: number, title = `Note ${count}`, body = 'Text'): object => ({ t: 'book-note', note: { id: id(count), title, body } });
const pin = (count: number, more: object = {}): object => ({ t: 'book-pin', pin: { id: id(count), x: 0.5, y: 0.5, kind: 'danger', title: 'Mill', body: 'Goblins', ...more } });
const share = (kind: 'note' | 'pin', count: number, how: 'gm' | 'all' | null): object => ({ t: 'book-share', kind, id: id(count), with: how });

let kept: KeptBooks;
let table: OpenTable;

/** The last message of a kind a player was sent, as their page reads it. */
function last<T extends GmMessage['t']>(player: string, t: T): Extract<GmMessage, { t: T }> | undefined {
  const sent = table.pages.of(player).all(t).at(-1);
  if (sent === undefined) return undefined;
  const read = parseGmMessage(sent);
  if (read === null) throw new Error('a message the page would not read');
  return read as Extract<GmMessage, { t: T }>;
}
const shared = (player: string): BookSharedMessage | undefined => last(player, 'book-shared');
const answers = (player: string): unknown[] => table.pages.of(player).all('book-taken').map(({ n, outcome }) => [n, outcome]);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('window', globalThis);
  workspace.leaves = [];
  workspace.presented = null;
  kept = keptBooks();
  table = await openTable(new BookShelf(kept), PLAYERS, { [BRANNOCH]: ANA, [MIRA]: BEN }, PLAYERS, { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: 'lib-mira' } });
  for (const player of [ANA, BEN]) table.from(player, PARTS);
  await advance(500);
});
afterEach(() => {
  workspace.assets = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('notes and pins shared with everyone', () => {
  it('reach the other players with the author\'s name, and leave them once they are the author\'s alone again', () => {
    table.from(ANA, note(1, 'The ford', 'Deep in spring'));
    table.from(ANA, pin(2));
    // Nothing is shared yet, which each page is told once, so what it knew of an earlier table goes.
    expect(shared(BEN)).toEqual({ t: 'book-shared', notes: [], pins: [] });
    table.from(ANA, share('note', 1, 'all'));
    table.from(ANA, share('pin', 2, 'all'));
    expect(shared(BEN)?.notes).toMatchObject([{ id: id(1), by: 'Ana', who: ANA, title: 'The ford', body: 'Deep in spring' }]);
    expect(shared(BEN)?.pins).toMatchObject([{ id: id(2), by: 'Ana', title: 'Mill' }]);
    // Their own are not told to them a second time.
    expect(shared(ANA)?.notes).toEqual([]);
    table.from(ANA, note(1, 'The ford', 'Dry in autumn'));
    expect(shared(BEN)?.notes[0]?.body).toBe('Dry in autumn');
    table.from(ANA, share('note', 1, null));
    expect(shared(BEN)?.notes).toEqual([]);
  });

  it('never tell another player what is the author\'s alone, or the GM\'s and theirs', async () => {
    table.from(ANA, note(1, 'SECRETALONE'));
    table.from(ANA, note(2, 'SECRETGM'));
    table.from(ANA, share('note', 2, 'gm'));
    table.from(ANA, pin(3, { title: 'SECRETPIN', shared: 'all' }));
    table.from(ANA, note(4, 'Open'));
    table.from(ANA, share('note', 4, 'all'));
    await advance(1_000);
    expect(shared(BEN)?.notes.map(({ title }) => title)).toEqual(['Open']);
    expect(traffic(table.pages.of(BEN).all())).not.toMatch(/SECRET/);
    expect(kept.dump()).toContain('"shared":"gm"');
  });

  it('leave out a pin on a map the reader\'s book does not hold', () => {
    table.from(ANA, pin(1, { map: 'f'.repeat(24) }));
    table.from(ANA, share('pin', 1, 'all'));
    table.from(ANA, pin(2));
    table.from(ANA, share('pin', 2, 'all'));
    expect(shared(BEN)?.pins.map((entry) => entry.id)).toEqual([id(2)]);
  });

  it('are not sent to a page that does not read them', async () => {
    const older = await openTable(new BookShelf(keptBooks()), PLAYERS);
    older.from(BEN, { t: 'book-parts', tiles: true, bag: true });
    older.from(ANA, note(1));
    older.from(ANA, share('note', 1, 'all'));
    await advance(1_000);
    expect(older.pages.of(BEN).all('book-shared')).toEqual([]);
  });
});

describe('how a player files their notes', () => {
  it('is kept beside the text, and a text written by an older page changes none of it', () => {
    table.from(ANA, note(1, 'A'));
    table.from(ANA, note(2, 'B'));
    table.from(ANA, { t: 'book-note-file', id: id(1), folder: 'People' });
    table.from(ANA, { t: 'book-note-order', ids: [id(2), id(1)] });
    table.from(ANA, share('note', 1, 'gm'));
    table.from(ANA, note(1, 'A again'));
    expect(kept.read(ANA_OWN)?.notes).toMatchObject([{ title: 'A again', folder: 'People', place: 1, shared: 'gm' }, { title: 'B', place: 0 }]);
    table.from(ANA, { t: 'book-note-file', id: id(1), folder: null });
    expect(kept.read(ANA_OWN)?.notes[0]).not.toHaveProperty('folder');
  });

  it('does not make a note of one the book does not hold, and touches nobody else\'s', () => {
    table.from(BEN, note(1, 'Ben\'s'));
    table.from(ANA, { t: 'book-note-file', id: id(1), folder: 'Stolen' });
    table.from(ANA, share('note', 1, 'all'));
    expect(kept.dump()).not.toContain('Stolen');
    expect(kept.dump()).not.toContain('"shared"');
    expect(kept.read(ANA_OWN)).toBeUndefined();
  });
});

describe('a numbered write', () => {
  it('is answered once it is kept, and an unnumbered one is not', () => {
    table.from(ANA, { ...note(1), n: 7 });
    table.from(ANA, note(2));
    expect(answers(ANA)).toEqual([[7, 'taken']]);
    expect(answers(BEN)).toEqual([]);
  });

  it('is answered as refused where the book does not take it, with the whole book', async () => {
    const before = table.pages.of(ANA).all('book').length;
    table.from(ANA, { t: 'book-item-delete', id: id(9), n: 3 });
    expect(answers(ANA)).toEqual([[3, 'refused']]);
    await advance(REFUSAL_BOOK_MS);
    expect(table.pages.of(ANA).all('book').length).toBe(before + 1);
  });

  it('that comes too fast is to be sent again: nothing of it is lost', async () => {
    for (let n = 1; n <= BOOK_BURST + 5; n += 1) table.from(ANA, { ...note(n), n });
    const late = answers(ANA).flatMap((answer) => ((answer as unknown[])[1] === 'later' ? [(answer as unknown[])[0]] : []));
    expect(late.length).toBeGreaterThan(0);
    await advance(10_000);
    for (const n of late) table.from(ANA, { ...note(n as number), n });
    expect(kept.read(ANA_OWN)?.notes).toHaveLength(BOOK_BURST + 5);
  });
});

describe('a character\'s sign', () => {
  it('tells a player\'s characters apart and is not the key of their book', () => {
    const ana = last(ANA, 'book')?.book.character;
    const ben = last(BEN, 'book')?.book.character;
    expect(ana?.who).toMatch(/^[0-9a-z]+$/);
    expect(ana?.who).not.toBe(ben?.who);
    expect(traffic(table.pages.of(ANA).all())).not.toContain('lib-brannoch');
  });
});
