import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import { parseSavedBook, type SavedBook } from '../../../../src/app/online/protocol/index.ts';
import { REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { SAVE_END_MS } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';
import { keepBookDeletes, type BookDelete } from '../../../../src/app/online/gm/savedBooks/bookDeletes.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeNotes } from './fakeNotes.ts';
import { workspace } from './fakeTable.ts';
import { ANA, ANA_OWN, BEN, BEN_OWN, cave, openTable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes, templateOf } from './statblockNotes.ts';

/** What the table server was asked to keep: each saved book by the URL it was put to. */
const saves: { url: string; body: unknown }[] = [];
/** What the table server was asked to delete. */
const deleted: string[] = [];
/** What the relay had been told when each deletion was asked for. */
const toldAtDelete: string[][] = [];
let answer = 204;

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
const PATH = 'Characters/Brannoch.md';
const PLOT = 'Orlok is the true heir.';
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'gear', label: 'Gear', type: 'text' },
  { key: 'plot', label: 'Plot', type: 'text' },
];
const BLOCKS: TemplateBlock[] = [
  { id: 'gear0001', type: 'stat', field: 'gear', look: 'run-in' },
  { id: 'plot0001', type: 'stat', field: 'plot', look: 'run-in' },
];
const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), players: { plot: 'hidden' } };
const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Brannoch\ngear: "[[Fireball|a wand of sparks]]"\nplot: "${PLOT}"\n---\nBody.\n`;
const ANA_NOTE = { id: 'a'.repeat(24), title: 'Ana only', body: 'The innkeeper owes me ten crowns.', at: 1 };
const ANA_PIN = { id: 'b'.repeat(24), x: 0.5, y: 0.5, kind: 'danger' as const, title: 'Ana\'s mill', body: 'Goblins under the wheel' };
const BEN_NOTE = { id: 'c'.repeat(24), title: 'Ben only', body: 'Mira hides a silver dagger.', at: 1 };

/** The last book saved for a player, as a page reads it. */
function savedOf(player: string): SavedBook | null {
  const last = saves.filter(({ url }) => url.endsWith(`/books/${player}`)).at(-1);
  return last === undefined ? null : parseSavedBook((last.body as { book?: unknown } | null)?.book);
}

const text = (book: SavedBook | null): string => JSON.stringify(book);

describe('the players\' books saved on the table server while a table runs', () => {
  let table: OpenTable;
  let shelf: BookShelf;
  let vault: FakeNotes;
  let statblocks: StatblockNotes;
  /** The folders the played campaign opens to its players, and who hears of another list. */
  let folders: readonly string[];
  let foldersChanged: () => void;
  /** The GM stops the table: its campaign is played no longer from the same moment on, and opens no folder. */
  const stopTable = (): void => {
    table.online.stop();
    folders = [];
    foldersChanged();
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    saves.length = 0;
    deleted.length = 0;
    toldAtDelete.length = 0;
    answer = 204;
    requests.answer = (request) => {
      if (!request.url.includes('/books')) return Promise.resolve({ status: 503, json: null });
      if (request.method === 'DELETE') {
        toldAtDelete.push(table.relay.outbox.told.map((told) => (told.t === 'players' ? `players ${told.players.map(({ id }) => id).join(' ')}` : told.t)));
        return Promise.resolve({ status: 204, json: void deleted.push(request.url) });
      }
      saves.push({ url: request.url, body: typeof request.body === 'string' ? JSON.parse(request.body) : null });
      return Promise.resolve({ status: answer, json: null });
    };
    workspace.leaves = [];
    workspace.presented = null;
    vault = new FakeNotes({ [PATH]: NOTE, 'Party/Fireball.md': 'Boom. See [[Burning]].', 'Party/Burning.md': 'It burns. Also [[Orlok]].', 'GM/Orlok.md': PLOT });
    folders = ['Party'];
    setNoteLinkGate(vaultNoteLinks(vault.app, { now: () => folders, onChange: (listener) => ((foldersChanged = listener), () => undefined) }));
    statblocks = new StatblockNotes().install();
    statblocks.put(PATH, TEMPLATE, NOTE);
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
    shelf = new BookShelf();
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [ANA_NOTE], pins: [ANA_PIN] });
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [BEN_NOTE] });
    // Ana is at the table; Ben, who plays Mira, is not.
    table = await openTable(shelf, [PLAYERS[0]!], undefined, PLAYERS);
    table.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
  });

  afterEach(() => {
    table.online.stop();
    requests.answer = null;
    setNoteLinkGate(null);
    setQuestGate(null);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('saves each player\'s book within half a minute, holding only what that player reads at the table', async () => {
    await advance(31_000);
    const ana = savedOf(ANA);
    const ben = savedOf(BEN);
    expect(ana?.messages.map(({ t }) => t)).toEqual(['book', 'book-statblock', 'book-party', 'book-shared', 'book-links', 'linked-note', 'linked-note']);
    expect(text(ana)).toContain('The innkeeper owes me ten crowns.');
    expect(text(ana)).toContain('Goblins under the wheel');
    expect(text(ana)).toContain('a wand of sparks');
    expect(text(ana)).toContain('Boom. See');
    expect(text(ana)).toContain('It burns.');
    // The player away is saved too, and reads nothing of Ana's
    expect(ben?.messages[0]?.t).toBe('book');
    expect(text(ben)).toContain('Mira hides a silver dagger.');
    for (const secret of ['The innkeeper owes me', 'Goblins under the wheel', 'a wand of sparks', 'Boom. See', 'It burns.']) expect(text(ben)).not.toContain(secret);
    expect(text(ana)).not.toContain('Mira hides a silver dagger.');
    // What no player reads is in no book: a hidden value, a note in a closed folder
    for (const book of [ana, ben]) expect(text(book)).not.toContain(PLOT);
  });

  it('holds the links a page is told and the notes they open by the same ids', async () => {
    await advance(31_000);
    const ana = savedOf(ANA);
    const links = ana?.messages.find((message) => message.t === 'book-links');
    const notes = ana?.messages.flatMap((message) => (message.t === 'linked-note' ? [message] : [])) ?? [];
    const fireball = links?.t === 'book-links' ? links.links.sheet?.find((link) => link.target === 'Fireball')?.id : undefined;
    expect(notes[0]?.id).toBe(fireball);
    expect(notes[1]?.id).toBe(notes[0]?.note?.links?.[0]?.id);
    const live = table.pages.of(ANA).all().filter(({ t }) => t === 'book-links').at(-1);
    expect(live).toEqual(links);
  });

  it('sends nothing where nothing changed, a change within half a minute, and at most once a minute', async () => {
    await advance(31_000);
    const first = saves.length;
    await advance(120_000);
    expect(saves.length).toBe(first);
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira sold the dagger.' }] });
    await advance(30_000);
    expect(saves.slice(first).map(({ url }) => url.split('/').at(-1))).toEqual([BEN]);
    expect(text(savedOf(BEN))).toContain('Mira sold the dagger.');
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira bought it back.' }] });
    await advance(40_000);
    expect(text(savedOf(BEN))).not.toContain('Mira bought it back.');
    await advance(30_000);
    expect(text(savedOf(BEN))).toContain('Mira bought it back.');
  });

  it('saves what changed as the table ends, and ends it all the same where the server does not answer', async () => {
    await advance(31_000);
    const first = saves.length;
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [{ ...ANA_NOTE, body: 'Paid back.' }] });
    table.online.stop();
    expect(table.online.table).toBeNull();
    await advance(100);
    expect(saves.slice(first).map(({ url }) => url.split('/').at(-1))).toEqual([ANA]);
    expect(text(savedOf(ANA))).toContain('Paid back.');
    expect(text(savedOf(ANA))).toContain('It burns.');
    await advance(SAVE_END_MS);
  });

  it('reads the notes of a short session as the table ends', async () => {
    table.online.stop();
    await advance(SAVE_END_MS);
    expect(text(savedOf(ANA))).toContain('Boom. See');
    expect(text(savedOf(ANA))).toContain('It burns.');
  });

  it('reads anew as the table ends the notes that changed, and leaves out one no link leads to any more', async () => {
    await advance(31_000);
    vault.put('Party/Fireball.md', 'Boom. Nothing more.');
    await advance(100);
    table.online.stop();
    await advance(SAVE_END_MS);
    expect(text(savedOf(ANA))).toContain('Boom. Nothing more.');
    expect(text(savedOf(ANA))).not.toContain('It burns.');
  });

  it('saves a statblock changed a moment before the table ends, also of a player who is gone', async () => {
    await advance(31_000);
    table.relay.outbox.leave(ANA);
    await advance(61_000);
    statblocks.edit(PATH, NOTE.replace('a wand of sparks', 'a wand of frost'));
    await advance(500);
    table.online.stop();
    await advance(100);
    expect(text(savedOf(ANA))).toContain('a wand of frost');
  });

  it('keeps every linked note in the save as the table ends, though its campaign is played no longer by then', async () => {
    await advance(31_000);
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [{ ...ANA_NOTE, body: 'Paid back.' }] });
    stopTable();
    await advance(SAVE_END_MS);
    expect(text(savedOf(ANA))).toContain('Paid back.');
    expect(text(savedOf(ANA))).toContain('Boom. See');
    expect(text(savedOf(ANA))).toContain('It burns.');
  });

  it('keeps the links and the last change in the save as the table ends while another save is under way', async () => {
    let answerFirst = (): void => undefined;
    const real = requests.answer!;
    requests.answer = async (request) => {
      if (request.url.endsWith(ANA)) await new Promise<void>((resolve) => (answerFirst = resolve));
      return real(request);
    };
    await advance(31_000);
    requests.answer = real;
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [{ ...ANA_NOTE, body: 'Paid back.' }] });
    stopTable();
    answerFirst();
    await advance(SAVE_END_MS);
    expect(text(savedOf(ANA))).toContain('Paid back.');
    expect(text(savedOf(ANA))).toContain('It burns.');
  });

  it('stops saving at a server from before saved books, without a word', async () => {
    answer = 404;
    await advance(31_000);
    const tried = saves.length;
    expect(tried).toBeGreaterThan(0);
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Changed.' }] });
    await advance(180_000);
    expect(saves.length).toBe(tried);
  });

  it('saves a player who leaves at once', async () => {
    await advance(31_000);
    const first = saves.length;
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [{ ...ANA_NOTE, body: 'Gone for the night.' }] });
    table.relay.outbox.leave(ANA);
    await advance(100);
    expect(saves.slice(first).map(({ url }) => url.split('/').at(-1))).toEqual([ANA]);
    expect(text(savedOf(ANA))).toContain('Gone for the night.');
  });

  it('deletes the saved book of a player removed from the campaign, and saves theirs no more', async () => {
    let kept: readonly BookDelete[] = [];
    const timers = { now: () => Date.now(), setTimer: (run: () => void, ms: number) => globalThis.setTimeout(run, ms) as unknown as number, clearTimer: (timer: number) => globalThis.clearTimeout(timer) };
    const stop = keepBookDeletes({ token: () => 'tok', id: () => 'one', signedOutByServer: () => undefined }, { read: () => kept, write: (next) => void (kept = next) }, undefined, timers);
    await advance(31_000);
    const first = saves.length;
    table.online.removeFromCampaign(BEN);
    await advance(100);
    expect(deleted).toEqual([`https://play.atlas-vtt.dev/api/tables/${'a'.repeat(26)}/books/${BEN}`]);
    // The relay forgot them first, so no save on its way brings the book back
    expect(toldAtDelete[0]?.slice(-2)).toEqual([`players ${ANA}`, 'kick']);
    expect(kept).toEqual([]);
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'After.' }] });
    await advance(120_000);
    expect(saves.slice(first).filter(({ url }) => url.endsWith(BEN))).toEqual([]);
    stop();
  });
});
