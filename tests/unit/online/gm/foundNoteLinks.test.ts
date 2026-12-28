import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { NO_STRETCH } from '../../../../src/app/grid/mapStretch';
import { parseGmMessage, type NoteLinks as SentLinks } from '../../../../src/app/online/protocol/index.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import type { LogStore } from '../../../../src/app/online/gm/log/logStore.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import { ANA, BEN, nameWorldMapTree, openTable, WORLD_MAP, type OpenTable } from './bookTableHarness.ts';
import { FakeNotes } from './fakeNotes.ts';
import { app, workspace, stopNow } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';

// The GM's marks draw with PIXI over Atlas's canvas, which a table of books has no use for.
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
const WELL = 'Places/Well.md';
const SIGN = { map: 'Scenes/World.atlasmap', pin: 'well', link: WELL };
/** Reading a note takes longer than the links wait before they are worked out, and than a table takes to start. */
const SLOW_MS = 3000;
/** Past the reading of a note, and the links after it. */
const READ_MS = SLOW_MS + 1000;

describe('the links in the notes players found at pins', () => {
  const own = { vault: app.vault, metadataCache: app.metadataCache };
  let notes: FakeNotes;
  let table: OpenTable;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new FakeNotes({ [WELL]: 'Deep. See [[Clue]].', 'Party/Clue.md': 'A key.', 'Party/Next.md': 'A door.' });
    const { vault, metadataCache } = notes.app;
    app.vault = { ...own.vault, getAbstractFileByPath: (path: string) => vault.getAbstractFileByPath(path), on: vault.on, offref: vault.offref, cachedRead: async (file: Parameters<App['vault']['cachedRead']>[0]) => (await new Promise((done) => setTimeout(done, SLOW_MS)), vault.cachedRead(file)) } as App['vault'];
    app.metadataCache = metadataCache;
    setNoteLinkGate(vaultNoteLinks(notes.app, { now: () => ['Party'], onChange: () => () => undefined }));
  });

  afterEach(() => {
    stopNow(table.online);
    Object.assign(app, own);
    setNoteLinkGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const linksOf = (player: string): SentLinks => {
    const read = parseGmMessage(table.pages.of(player).all().filter(({ t }) => t === 'book-links').at(-1));
    return read?.t === 'book-links' ? read.links : {};
  };
  const found = (player: string): string[] => (linksOf(player).found ?? []).map((link) => link.target);

  async function open(logStore?: LogStore): Promise<void> {
    table = await openTable(new BookShelf(), PLAYERS, undefined, undefined, undefined, logStore);
    nameWorldMapTree({ root: 'world', levels: [{ key: 'world', title: 'World', image: WORLD_MAP, stretch: NO_STRETCH, entrances: [], signs: [{ x: 600, y: 200, ...SIGN }] }] });
    await advance(1000);
  }

  /** A player opens the sign of the well on the world map. */
  async function find(player: string): Promise<void> {
    const book = table.pages.of(player).all().map((body) => parseGmMessage(body)).filter((body) => body?.t === 'book').at(-1);
    table.from(player, { t: 'sign-found', sign: book?.t === 'book' ? book.book.worldMap?.signs?.[0]?.id : '' });
    await advance(READ_MS);
  }

  it('open once the log shows no line of the note, for who opens its pin again, and follow what the GM writes in it', async () => {
    await open();
    await find(ANA);
    expect(found(ANA)).toEqual(['Clue']);
    const { log } = table.online.table!;
    log.remove(log.entries().find((entry) => entry.kind === 'found')?.id ?? '');
    await advance(READ_MS);
    expect(found(BEN)).toEqual([]);
    await find(BEN);
    expect(found(BEN)).toEqual(['Clue']);
    notes.put(WELL, 'Deep. See [[Clue]] and [[Next]].');
    await advance(READ_MS);
    expect(found(BEN)).toEqual(['Clue', 'Next']);
  });

  it('open after a reload, though the note is as it was', async () => {
    let kept: unknown;
    const logStore: LogStore = { read: () => kept, write: (log) => void (kept = JSON.parse(JSON.stringify(log))) };
    await open(logStore);
    await find(ANA);
    table.online.close();
    table = await openTable(new BookShelf(), PLAYERS, undefined, undefined, undefined, logStore);
    expect(found(ANA)).toEqual([]);
    await advance(READ_MS);
    expect(found(ANA)).toEqual(['Clue']);
  });
});
