import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import { parseSavedBook, type SavedBook } from '../../../../src/app/online/protocol/index.ts';
import { REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { stopCompanionTimers } from '../../../../src/app/online/gm/companionTimers.ts';
import { SAVE_END_MS, SAVE_READ_MS } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';
import { keepBookDeletes, type BookDelete } from '../../../../src/app/online/gm/savedBooks/bookDeletes.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeNotes } from './fakeNotes.ts';
import { playedCampaigns } from './fakeSeats.ts';
import { workspace } from './fakeTable.ts';
import { ANA, ANA_OWN, BEN, BEN_OWN, BRANNOCH, MIRA, SAVED, cave, openTable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes, templateOf } from './statblockNotes.ts';

/** What the table server was asked to keep: each saved book by the URL it was put to, and how the table and its campaign stood then. */
const saves: { url: string; body: unknown; ended: boolean; playing: string | null }[] = [];
/** What the table server was asked to delete. */
const deleted: string[] = [];
/** What the relay had been told when each deletion was asked for. */
const toldAtDelete: string[][] = [];
let answer = 204;
/** Where set, the server answers a save only once the test lets it: each answer waiting, in order. */
let held: (() => void)[] | null = null;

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
const savedTo = (from = 0): (string | undefined)[] => saves.slice(from).map(({ url }) => url.split('/').at(-1));

describe('the players\' books saved on the table server while a table runs', () => {
  let table: OpenTable;
  let shelf: BookShelf;
  let vault: FakeNotes;
  let statblocks: StatblockNotes;
  /** The campaign the table plays: the folders it opens to its players close as it is played no longer. */
  let campaigns: ReturnType<typeof playedCampaigns>;
  const ended = (): boolean => table.relay.outbox.told.some(({ t }) => t === 'end');
  const changeBen = (): void => shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira sold the dagger.' }] });
  const changeAna = (body = 'Paid back.'): void => shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [{ ...ANA_NOTE, body }] });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    saves.length = 0;
    deleted.length = 0;
    toldAtDelete.length = 0;
    answer = 204;
    held = null;
    requests.answer = async (request) => {
      if (!request.url.includes('/books')) return { status: 503, json: null };
      if (request.method === 'DELETE') {
        toldAtDelete.push(table.relay.outbox.told.map((told) => (told.t === 'players' ? `players ${told.players.map(({ id }) => id).join(' ')}` : told.t)));
        return { status: 204, json: void deleted.push(request.url) };
      }
      saves.push({ url: request.url, body: typeof request.body === 'string' ? JSON.parse(request.body) : null, ended: ended(), playing: campaigns.playing() });
      const waiting = held;
      if (waiting !== null) await new Promise<void>((resolve) => waiting.push(resolve));
      return { status: answer, json: null };
    };
    workspace.leaves = [];
    workspace.presented = null;
    vault = new FakeNotes({ [PATH]: NOTE, 'Party/Fireball.md': 'Boom. See [[Burning]].', 'Party/Burning.md': 'It burns. Also [[Orlok]].', 'GM/Orlok.md': PLOT });
    const owners = { [BRANNOCH]: ANA, [MIRA]: BEN };
    campaigns = playedCampaigns(PLAYERS, { owners, playerTokens: {} });
    setNoteLinkGate(vaultNoteLinks(vault.app, { now: () => (campaigns.playing() === 'c1' ? ['Party'] : []), onChange: (listener) => campaigns.onChange(listener) }));
    statblocks = new StatblockNotes().install();
    statblocks.put(PATH, TEMPLATE, NOTE);
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
    shelf = new BookShelf();
    shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [ANA_NOTE], pins: [ANA_PIN] });
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [BEN_NOTE] });
    // Ana is at the table; Ben, who plays Mira, is not.
    table = await openTable(shelf, [PLAYERS[0]!], owners, PLAYERS, {}, undefined, campaigns);
    table.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
  });

  afterEach(() => {
    // Twice: a table still saving its books ends at once
    table.online.stop();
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

  it('names in each save the table that saves it, by the hash of its host secret', async () => {
    await advance(31_000);
    const hash = createHash('sha256').update(SAVED.secret).digest('hex');
    expect(saves.map(({ body }) => (body as { table?: unknown }).table)).toEqual([hash, hash]);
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
    expect(savedTo(first)).toEqual([BEN]);
    expect(text(savedOf(BEN))).toContain('Mira sold the dagger.');
    shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira bought it back.' }] });
    await advance(40_000);
    expect(text(savedOf(BEN))).not.toContain('Mira bought it back.');
    await advance(30_000);
    expect(text(savedOf(BEN))).toContain('Mira bought it back.');
  });

  it.each([404, 409])('stops saving for this table where the server answers %i, without a word', async (status) => {
    answer = status;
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
    changeAna('Gone for the night.');
    table.relay.outbox.leave(ANA);
    await advance(100);
    expect(savedTo(first)).toEqual([ANA]);
    expect(text(savedOf(ANA))).toContain('Gone for the night.');
  });

  it('deletes the saved book of a player removed from the campaign, and saves theirs no more', async () => {
    let kept: readonly BookDelete[] = [];
    const timers = { now: () => Date.now(), setTimer: (run: () => void, ms: number) => globalThis.setTimeout(run, ms) as unknown as number, clearTimer: (timer: number) => globalThis.clearTimeout(timer) };
    const stop = keepBookDeletes({ token: () => 'tok', signedOutByServer: () => undefined }, { read: () => kept, write: (next) => void (kept = next) }, undefined, timers);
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

  describe('as the GM stops the table', () => {
    it('saves what changed while the table still runs whole, notes read anew among it, and only then ends it, its campaign last', async () => {
      await advance(31_000);
      const first = saves.length;
      changeAna();
      vault.put('Party/Burning.md', 'It burns brighter.');
      table.online.stop();
      expect(table.online.status()).toBe('stopping');
      expect(ended()).toBe(false);
      await advance(SAVE_END_MS);
      expect(savedTo(first)).toEqual([ANA]);
      expect(saves.slice(first).map(({ ended: over, playing }) => ({ over, playing }))).toEqual([{ over: false, playing: 'c1' }]);
      expect(text(savedOf(ANA))).toContain('Paid back.');
      expect(text(savedOf(ANA))).toContain('It burns brighter.');
      expect(table.online.table).toBeNull();
      expect(table.relay.outbox.told.at(-1)?.t).toBe('end');
      expect(campaigns.playing()).toBeNull();
    });

    it.each([['is read a moment later', 0], ['hangs past the deadline', SAVE_END_MS]])('saves what players change while it is stopping too, a note taken back then is in no saved book, where the note another\'s save waits for %s', async (_, hangs) => {
      const share = (how: 'all' | null): void => table.from(ANA, { t: 'book-share', kind: 'note', id: ANA_NOTE.id, with: how });
      share('all');
      await advance(31_000);
      expect(text(savedOf(BEN))).toContain('The innkeeper owes me ten crowns.');
      // Ana's save waits for a note, so the table is still stopping as she takes hers back.
      const release = vault.hang('Party/Burning.md');
      changeBen();
      vault.put('Party/Burning.md', 'It burns brighter.');
      table.online.stop();
      await advance(150);
      share(null);
      await advance(hangs);
      release();
      await advance(SAVE_END_MS);
      expect(text(savedOf(BEN))).toContain('Mira sold the dagger.');
      expect(text(savedOf(BEN))).not.toContain('The innkeeper owes me ten crowns.');
      expect(ended()).toBe(true);
    });

    it('saves a note taken back while the save that still holds it is answered, across the end of the time for reading', async () => {
      const share = (how: 'all' | null): void => table.from(ANA, { t: 'book-share', kind: 'note', id: ANA_NOTE.id, with: how });
      await advance(31_000);
      const release = vault.hang('Party/Burning.md');
      vault.put('Party/Burning.md', 'It burns brighter.');
      changeAna();
      table.online.stop();
      await advance(2_650);
      const answers: (() => void)[] = [];
      held = answers;
      table.from(ANA, { t: 'book-share', kind: 'note', id: ANA_NOTE.id, with: 'all' });
      await advance(150);
      expect(text(savedOf(BEN)), 'the save under way holds it').toContain('Paid back.');
      share(null);
      await advance(100);
      release();
      await advance(350);
      held = null;
      for (const reply of answers) reply();
      await advance(SAVE_END_MS);
      expect(text(savedOf(BEN))).not.toContain('Paid back.');
      expect(ended()).toBe(true);
    });

    it('saves a change made after the time for reading notes, of what was read by then', async () => {
      await advance(31_000);
      // The server answers Ana's save late, so the table is still stopping.
      const answers: (() => void)[] = [];
      held = answers;
      changeAna();
      table.online.stop();
      await advance(SAVE_READ_MS + 200);
      held = null;
      changeBen();
      await advance(300);
      for (const reply of answers) reply();
      await advance(SAVE_END_MS);
      expect(text(savedOf(BEN))).toContain('Mira sold the dagger.');
      expect(text(savedOf(ANA))).toContain('It burns.');
      expect(ended()).toBe(true);
    });

    it('ends at once where nothing changed since the last save', async () => {
      await advance(31_000);
      const first = saves.length;
      table.online.stop();
      expect(table.online.table).toBeNull();
      expect(ended()).toBe(true);
      expect(campaigns.playing()).toBeNull();
      await advance(SAVE_END_MS);
      expect(saves.length).toBe(first);
    });

    it('reads the notes of a short session before it ends', async () => {
      table.online.stop();
      await advance(SAVE_END_MS);
      expect(text(savedOf(ANA))).toContain('Boom. See');
      expect(text(savedOf(ANA))).toContain('It burns.');
      expect(ended()).toBe(true);
    });

    it('leaves out at the deadline a note whose read hangs, sends what was read, and nothing of it later', async () => {
      const release = vault.hang('Party/Burning.md');
      changeAna();
      table.online.stop();
      await advance(SAVE_READ_MS);
      expect(text(savedOf(ANA))).toContain('Paid back.');
      expect(text(savedOf(ANA))).toContain('Boom. See');
      expect(text(savedOf(ANA))).not.toContain('It burns');
      await advance(SAVE_END_MS);
      expect(ended()).toBe(true);
      const sent = saves.length;
      release();
      await advance(60_000);
      expect(saves.length).toBe(sent);
    });

    it('waits for a save whose answer hangs only until the deadline, and sends nothing later', async () => {
      held = [];
      await advance(31_000);
      expect(savedTo().sort()).toEqual([ANA, BEN]);
      changeAna();
      table.online.stop();
      await advance(SAVE_END_MS);
      expect(table.online.table).toBeNull();
      expect(ended()).toBe(true);
      const sent = saves.length;
      for (const late of held.splice(0)) late();
      await advance(60_000);
      expect(saves.length).toBe(sent);
      expect(saves.every(({ ended: over }) => !over)).toBe(true);
    });

    it('sends the last change once a save under way was answered in time', async () => {
      held = [];
      await advance(31_000);
      changeAna();
      table.online.stop();
      for (const answered of held.splice(0)) answered();
      held = null;
      await advance(SAVE_END_MS);
      expect(text(savedOf(ANA))).toContain('Paid back.');
      expect(text(savedOf(ANA))).toContain('It burns.');
    });

    it('ends at the deadline where reads and answers come late, its campaign with it, and sends nothing after', async () => {
      held = [];
      const release = vault.hang('Party/Fireball.md');
      shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira sold the dagger.' }] });
      table.online.stop();
      await advance(SAVE_END_MS - 1);
      expect(table.online.status()).toBe('stopping');
      expect(campaigns.playing()).toBe('c1');
      await advance(1);
      expect(table.online.table).toBeNull();
      expect(ended()).toBe(true);
      expect(campaigns.playing()).toBeNull();
      const sent = saves.length;
      release();
      for (const late of held.splice(0)) late();
      await advance(60_000);
      expect(saves.length).toBe(sent);
    });

    it.each([
      ['it is stopped again', (): unknown => table.online.stop()],
      ['its campaign is played no longer', (): unknown => campaigns.stop()],
      ['Obsidian closes', (): unknown => table.online.close()],
      ['another table is started', (): unknown => table.online.start(table.tab.leaf, 'c1')],
    ])('ends at once where %s meanwhile, and sends nothing more', async (_what, meanwhile) => {
      const release = vault.hang('Party/Fireball.md');
      changeAna();
      table.online.stop();
      expect(table.online.status()).toBe('stopping');
      void meanwhile();
      expect(table.online.table).toBeNull();
      expect(ended()).toBe(true);
      expect(campaigns.playing()).toBeNull();
      const sent = saves.length;
      release();
      await advance(SAVE_END_MS + 60_000);
      expect(saves.length).toBe(sent);
    });

    it('saves a statblock changed a moment before, also of a player who is gone', async () => {
      await advance(31_000);
      table.relay.outbox.leave(ANA);
      await advance(61_000);
      statblocks.edit(PATH, NOTE.replace('a wand of sparks', 'a wand of frost'));
      await advance(500);
      table.online.stop();
      await advance(SAVE_END_MS);
      expect(text(savedOf(ANA))).toContain('a wand of frost');
    });
  });

  describe('as Obsidian closes', () => {
    it('sends at once, with no timer left, a book that changed and needs no read, whole, and leaves the table to be taken up again', async () => {
      await advance(31_000);
      const first = saves.length;
      changeAna();
      table.online.close();
      stopCompanionTimers();
      await advance(0);
      expect(savedTo(first)).toEqual([ANA]);
      expect(text(savedOf(ANA))).toContain('Paid back.');
      expect(text(savedOf(ANA))).toContain('It burns.');
      expect(ended()).toBe(false);
      expect(campaigns.playing()).toBe('c1');
    });

    it('reads no note: a book that would need one stays as last saved', async () => {
      await advance(31_000);
      const first = saves.length;
      changeAna();
      vault.put('Party/Fireball.md', 'Boom. Nothing more.');
      shelf.keep(BEN_OWN, { ...EMPTY_BOOK, notes: [{ ...BEN_NOTE, body: 'Mira sold the dagger.' }] });
      table.online.close();
      stopCompanionTimers();
      await advance(10_000);
      expect(savedTo(first)).toEqual([BEN]);
      expect(text(savedOf(ANA))).toContain('Boom. See');
    });
  });
});
