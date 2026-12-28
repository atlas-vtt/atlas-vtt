import { characterBase, parseGmMessage, writeBase, type BookSharedMessage, type GmMessage, type WritingShare } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOK_BURST, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { setQuestGate, type HandedQuest } from '../../../../src/app/online/gm/book/questGate.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { ANA, ANA_OWN, BEN, BRANNOCH, keptBooks, MIRA, nameWorldMap, openTable, traffic, WORLD_MAP, type KeptBooks, type OpenTable } from './bookTableHarness.ts';
import { workspace, stopNow } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';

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
/** What a device's writes go by. */
const PHONE = '0a1b2c3d';
const PARTS = { t: 'book-parts', tiles: true, fog: true, bag: true, shared: true };
const note = (count: number, title = `Note ${count}`, body = 'Text'): object => ({ t: 'book-note', note: { id: id(count), title, body } });
const pin = (count: number, more: object = {}): object => ({ t: 'book-pin', pin: { id: id(count), x: 0.5, y: 0.5, kind: 'danger', title: 'Mill', body: 'Goblins', ...more } });
const share = (kind: 'note' | 'pin', count: number, how: WritingShare | null): object => ({ t: 'book-share', kind, id: id(count), with: how });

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
  stopNow(table.online);
  setQuestGate(null);
  workspace.assets = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('notes and pins shared with everyone', () => {
  it('reach the other players with the author\'s name, and leave them once they are the author\'s alone again', () => {
    table.from(ANA, note(1, 'The ford', 'Deep in spring'));
    table.from(ANA, pin(2));
    // Nothing is shared yet, which each page is told once, so what it knew of an earlier table goes.
    expect(shared(BEN)).toEqual({ t: 'book-shared', notes: [], pins: [], players: [{ id: ANA, name: 'Ana' }] });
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

  it('leave out a pin on the world map itself for a reader whose book holds none, until it holds one', async () => {
    nameWorldMap(null);
    await advance(1_000);
    table.from(ANA, pin(1, { title: 'SECRETPLACE' }));
    table.from(ANA, share('pin', 1, 'all'));
    table.from(ANA, note(2, 'Open'));
    table.from(ANA, share('note', 2, 'all'));
    await advance(1_000);
    expect(shared(BEN)?.notes).toHaveLength(1);
    expect(shared(BEN)?.pins).toEqual([]);
    expect(traffic(table.pages.of(BEN).all())).not.toContain('SECRETPLACE');
    nameWorldMap(WORLD_MAP);
    await advance(1_000);
    expect(shared(BEN)?.pins).toMatchObject([{ title: 'SECRETPLACE' }]);
  });

  it('are not sent to a page that does not read them', async () => {
    const older = await openTable(new BookShelf(keptBooks()), PLAYERS);
    older.from(BEN, { t: 'book-parts', tiles: true, bag: true });
    older.from(ANA, note(1));
    older.from(ANA, share('note', 1, 'all'));
    await advance(1_000);
    expect(older.pages.of(BEN).all('book-shared')).toEqual([]);
    stopNow(older.online);
  });
});

describe('an id another player shares', () => {
  it('is that player\'s: nobody else writes a note or pin under it, and what they wrote elsewhere stays theirs', async () => {
    table.from(ANA, note(1, 'The ford'));
    table.from(ANA, share('note', 1, 'all'));
    table.from(ANA, pin(2));
    table.from(BEN, { ...note(1, 'Stolen'), n: 1, by: PHONE });
    table.from(BEN, { ...pin(2, { title: 'Stolen' }), n: 2, by: PHONE });
    expect(answers(BEN)).toEqual([[1, 'refused'], [2, 'refused']]);
    expect(kept.dump()).not.toContain('Stolen');
    expect(shared(BEN)?.notes).toHaveLength(1);
    // The author writes on, and the id of a pin is free for a note.
    table.from(ANA, { ...note(1, 'The ford, again'), n: 1, by: PHONE });
    table.from(BEN, { ...note(2, 'Mine'), n: 3, by: PHONE });
    expect([answers(ANA), answers(BEN).at(-1)]).toEqual([[[1, 'taken']], [3, 'taken']]);
  });
});

describe('a shared note on a quest, without a title of its own', () => {
  const quest = (title: string): HandedQuest => ({ id: id(40), kind: 'main', state: 'open', title, body: '', place: null, xp: 0, rewards: [] });

  it('goes by the quest\'s title as players read it, and by none once the GM hides the quest', async () => {
    let quests = [quest('The Secret Cult')];
    const listeners = new Set<() => void>();
    const change = async (next: HandedQuest[]): Promise<void> => {
      quests = next;
      for (const listener of listeners) listener();
      await advance(1_000);
    };
    setQuestGate({ quests: () => Promise.resolve(quests), asset: () => undefined, onChange: (listener) => (listeners.add(listener), () => void listeners.delete(listener)) });
    await advance(1_000);
    table.from(ANA, { t: 'book-note', note: { id: id(1), title: '', body: 'They meet at night', quest: id(40) } });
    table.from(ANA, share('note', 1, 'all'));
    expect(shared(BEN)?.notes[0]?.title).toBe('The Secret Cult');
    await change([quest('The Cult')]);
    expect(shared(BEN)?.notes[0]?.title).toBe('The Cult');
    const since = table.pages.mark();
    await change([]);
    expect(shared(BEN)?.notes[0]?.title).toBe('');
    // A page that comes now is told no more.
    table.relay.outbox.leave(BEN);
    table.relay.outbox.join({ id: BEN, name: 'Ben' });
    table.from(BEN, PARTS);
    await advance(1_000);
    expect(traffic(table.pages.since(since)[BEN] ?? [])).not.toContain('Cult');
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

describe('a stamped write', () => {
  const purse = (from: number, to: number): object => ({ t: 'book-purse', from: [{ name: 'Gold', amount: from }], purse: [{ name: 'Gold', amount: to }] });
  const gold = (): number | undefined => kept.read('lib-brannoch')?.purse[0]?.amount;
  const as = (n: number, by = PHONE): object => ({ n, by });

  it('is answered once it is kept, and one without a stamp is not', () => {
    table.from(ANA, { ...note(1), ...as(7) });
    table.from(ANA, note(2));
    expect(answers(ANA)).toEqual([[7, 'taken']]);
    expect(answers(BEN)).toEqual([]);
  });

  it('that comes again is answered as it was and done once, also by an Atlas that was restarted since', async () => {
    table.from(ANA, { ...purse(0, 50), ...as(1) });
    table.from(ANA, { ...purse(50, 47), ...as(2) });
    table.from(ANA, { ...purse(50, 47), ...as(2) });
    expect(gold()).toBe(47);
    expect(answers(ANA)).toEqual([[1, 'taken'], [2, 'taken'], [2, 'taken']]);
    stopNow(table.online);
    workspace.leaves = [];
    table = await openTable(new BookShelf(kept), PLAYERS, { [BRANNOCH]: ANA, [MIRA]: BEN }, PLAYERS, { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: 'lib-mira' } });
    await advance(500);
    // The book says what became of it, to its player and nobody else.
    expect(last(ANA, 'book')?.taken).toEqual([[PHONE, 2, 'taken']]);
    expect(traffic(table.pages.of(BEN).all())).not.toContain(PHONE);
    table.from(ANA, { ...purse(50, 47), ...as(2) });
    table.from(ANA, { ...purse(47, 40), ...as(2, 'ffffffff') });
    expect(gold()).toBe(40);
  });

  it('that is refused stays refused, and the whole book follows', async () => {
    const before = table.pages.of(ANA).all('book').length;
    table.from(ANA, { t: 'book-item-delete', id: id(9), ...as(1) });
    table.from(ANA, { ...purse(0, 5), ...as(1) });
    table.from(ANA, { ...purse(0, 5), ...as(2) });
    expect(answers(ANA)).toEqual([[1, 'refused'], [1, 'refused'], [2, 'taken']]);
    expect(gold()).toBe(5);
    await advance(REFUSAL_BOOK_MS);
    expect(table.pages.of(ANA).all('book').length).toBeGreaterThan(before);
  });

  it('that fails here is refused, and those after it are taken', () => {
    const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(kept, 'write').mockImplementationOnce(() => { throw new Error('disk'); });
    table.from(ANA, { ...purse(0, 5), ...as(1) });
    table.from(ANA, { ...purse(0, 5), ...as(2) });
    expect(answers(ANA)).toEqual([[1, 'refused'], [2, 'taken']]);
    expect(failed).toHaveBeenCalledOnce();
    failed.mockRestore();
  });

  it('that comes too fast is to be sent again: nothing of it is lost', async () => {
    for (let n = 1; n <= BOOK_BURST + 1; n += 1) table.from(ANA, { ...note(n), ...as(n) });
    expect(answers(ANA).at(-1)).toEqual([BOOK_BURST + 1, 'later']);
    await advance(10_000);
    table.from(ANA, { ...note(BOOK_BURST + 1), ...as(BOOK_BURST + 1) });
    expect(kept.read(ANA_OWN)?.notes).toHaveLength(BOOK_BURST + 1);
  });

  it('are held back by a page that asks for its maps another way again and again', async () => {
    const before = table.pages.of(ANA).all('book-taken').length;
    for (let turn = 0; turn < 2 * BOOK_BURST; turn += 1) table.from(ANA, { ...PARTS, tiles: turn % 2 === 0 });
    table.from(ANA, { ...note(1), ...as(1) });
    expect(answers(ANA).slice(before)).toEqual([[1, 'later']]);
    // The same word again costs nothing: a page says it with every book.
    await advance(60_000);
    table.from(ANA, PARTS);
    for (let turn = 0; turn < 2 * BOOK_BURST; turn += 1) table.from(ANA, PARTS);
    table.from(ANA, { ...note(1), ...as(1) });
    expect(answers(ANA).at(-1)).toEqual([1, 'taken']);
  });

  it('made on something else than what is there now is not made: its player hears so, then what is there', async () => {
    table.from(ANA, note(1, 'The ford', 'Deep'));
    const read = (body: string): string => writeBase(null, { title: 'The ford', body, quest: null });
    table.from(ANA, { ...note(1, 'The ford', 'Dry'), ...as(1, 'ffffffff'), on: read('Deep') });
    const since = table.pages.mark();
    table.from(ANA, { ...note(1, 'The ford', 'Frozen'), ...as(1), on: read('Deep') });
    expect(answers(ANA)).toEqual([[1, 'taken'], [1, 'both']]);
    expect(kept.read(ANA_OWN)?.notes).toMatchObject([{ body: 'Dry' }]);
    await advance(REFUSAL_BOOK_MS);
    const told = table.pages.of(ANA).since(since).map(({ t }) => t).filter((t) => t === 'book' || t === 'book-taken');
    expect(told).toEqual(['book-taken', 'book']);
    expect(last(ANA, 'book')?.taken).toContainEqual([PHONE, 1, 'both']);
    table.from(ANA, { ...note(1, 'The ford', 'Frozen'), ...as(2), on: read('Dry') });
    expect(answers(ANA).at(-1)).toEqual([2, 'taken']);
  });

  it('of a note made on both what it read and who read it is not made where either is another by now: no text finds readers its player did not see, and no reader a text', () => {
    const on = (body: string, readers: WritingShare | null): string => writeBase(null, { text: { title: 'The ford', body, quest: null }, shared: readers });
    const held = (): unknown => kept.read(ANA_OWN)?.notes.map(({ body, shared: readers }) => [body, readers ?? null]);
    table.from(ANA, note(1, 'The ford', 'Deep'));
    // A private text of another device's came before the share, and then the note was opened before a private text.
    table.from(ANA, { ...note(1, 'The ford', 'My plan'), ...as(1, 'ffffffff'), on: on('Deep', null) });
    table.from(ANA, { ...share('note', 1, 'all'), ...as(1), on: on('Deep', null) });
    expect(held()).toEqual([['My plan', null]]);
    table.from(ANA, { ...share('note', 1, 'all'), ...as(2, 'ffffffff'), on: on('My plan', null) });
    table.from(ANA, { ...note(1, 'The ford', 'My secret'), ...as(2), on: on('My plan', null) });
    table.from(ANA, { t: 'book-note-delete', id: id(1), ...as(3), on: on('My plan', null) });
    expect(held()).toEqual([['My plan', 'all']]);
    table.from(ANA, { ...note(1, 'The ford', 'Our plan'), ...as(4), on: on('My plan', 'all') });
    expect(answers(ANA)).toEqual([[1, 'taken'], [1, 'both'], [2, 'taken'], [2, 'both'], [3, 'both'], [4, 'taken']]);
    // A page of the level before says the one alone.
    table.from(ANA, { ...share('note', 1, null), ...as(5), on: writeBase(null, 'all') });
    expect(held()).toEqual([['Our plan', null]]);
  });

  it('of a pin made on both is taken while both hold, its end and a note\'s too, and not where the readers are others', () => {
    const at = (kind: string, readers: WritingShare | null): string => writeBase(null, { text: { map: null, x: 0.5, y: 0.5, kind, title: 'Mill', body: 'Goblins' }, shared: readers });
    const whole = (readers: WritingShare | null): string => writeBase(null, { text: { title: 'The ford', body: 'Deep', quest: null }, shared: readers });
    table.from(ANA, pin(1));
    table.from(ANA, note(2, 'The ford', 'Deep'));
    const writes: readonly (readonly [object, string, string])[] = [
      [share('pin', 1, 'gm'), at('danger', 'all'), 'both'], [share('pin', 1, 'gm'), at('danger', null), 'taken'],
      [pin(1, { kind: 'treasure' }), at('danger', null), 'both'], [pin(1, { kind: 'treasure' }), at('danger', 'gm'), 'taken'],
      [{ t: 'book-pin-delete', id: id(1) }, at('treasure', null), 'both'], [{ t: 'book-pin-delete', id: id(1) }, at('treasure', 'gm'), 'taken'],
      [{ t: 'book-note-delete', id: id(2) }, whole('all'), 'both'], [{ t: 'book-note-delete', id: id(2) }, whole(null), 'taken'],
    ];
    writes.forEach(([write, on], index) => table.from(ANA, { ...write, ...as(index + 1), on }));
    expect(answers(ANA)).toEqual(writes.map(([, , outcome], index) => [index + 1, outcome]));
    expect(kept.read(ANA_OWN)).toMatchObject({ notes: [], pins: [] });
  });

  it('of a note on a quest is made on that quest too', () => {
    const on = (quest: string | null): string => writeBase(null, { text: { title: '', body: 'A fake', quest }, shared: null });
    const mine = (body: string): object => ({ t: 'book-note', note: { id: id(1), title: '', body, quest: id(9) } });
    kept.put(ANA_OWN, { ...EMPTY_BOOK, notes: [{ id: id(1), title: '', body: 'A fake', quest: id(9), at: 1 }] });
    table.from(ANA, { ...mine('It is real'), ...as(1), on: on(null) });
    table.from(ANA, { ...mine('It is real'), ...as(2), on: on(id(9)) });
    expect(answers(ANA)).toEqual([[1, 'both'], [2, 'taken']]);
  });

  it('made on something that does not read is not made; one that says nothing of it is, as from an older page', () => {
    for (const [n, on] of [[1, 'no base'], [2, 7], [3, null], [4, '']] as const) table.from(ANA, { ...note(1, 'The ford', 'Deep'), ...as(n), on });
    expect(answers(ANA).map(([, outcome]) => outcome)).toEqual(['both', 'both', 'both', 'both']);
    table.from(ANA, { ...note(1, 'The ford', 'Deep'), on: 'no base' });
    expect(kept.read(ANA_OWN)?.notes ?? []).toEqual([]);
    table.from(ANA, { ...note(1, 'The ford', 'Deep'), ...as(5) });
    expect(answers(ANA).at(-1)).toEqual([5, 'taken']);
  });

  it('meant for a character the player no longer plays spends nothing of the one they play', () => {
    const who = last(ANA, 'book')?.book.character?.who ?? '';
    table.from(ANA, { ...purse(0, 9), ...as(1), on: writeBase('other', null) });
    table.from(ANA, { ...purse(0, 5), ...as(2), on: writeBase(who, null) });
    expect(answers(ANA)).toEqual([[1, 'both'], [2, 'taken']]);
    expect(gold()).toBe(5);
  });

  it('that names its character alone is taken whatever the thing holds by now, with a number or without one, and for no other', async () => {
    const who = last(ANA, 'book')?.book.character?.who ?? '';
    const slots = (name: string): object => ({ t: 'book-slots', slots: { hidden: [], own: [{ id: id(1), name }] } });
    const pouch = (): unknown => last(ANA, 'book')?.book.slots.own.map(({ name }) => name);
    table.from(ANA, { ...slots('Pouch'), ...as(1), on: writeBase(who, { hidden: ['head'], own: [] }) });
    table.from(ANA, { ...slots('Pouch'), ...as(2), on: characterBase(who) });
    table.from(ANA, { ...slots('Pocket'), ...as(3), on: characterBase('other') });
    expect(answers(ANA)).toEqual([[1, 'both'], [2, 'taken'], [3, 'both']]);
    table.from(ANA, { ...slots('Pocket'), on: characterBase('other') });
    await advance(REFUSAL_BOOK_MS);
    expect(pouch()).toEqual(['Pouch']);
    table.from(ANA, { ...slots('Pocket'), on: characterBase(who) });
    // A note is its player's, whoever they play: a character's name says nothing of it
    table.from(ANA, { ...note(1, 'The ford', 'Deep'), ...as(4), on: characterBase(who) });
    expect(answers(ANA).at(-1)).toEqual([4, 'both']);
    await advance(2 * REFUSAL_BOOK_MS);
    expect(pouch()).toEqual(['Pocket']);
  });

  it('from another device of the player that a sync tool brought here reaches the page they have open', async () => {
    table.from(ANA, note(1, 'Here'));
    await advance(REFUSAL_BOOK_MS);
    const before = table.pages.of(ANA).all('book').length;
    const book = kept.read(ANA_OWN) ?? EMPTY_BOOK;
    kept.put(ANA_OWN, { ...book, notes: [...book.notes, { id: id(2), title: 'There', body: '', at: 1 }] });
    await advance(REFUSAL_BOOK_MS);
    expect(table.pages.of(ANA).all('book').length).toBe(before + 1);
    expect(last(ANA, 'book')?.book.notes.map(({ title }) => title)).toEqual(['Here', 'There']);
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
