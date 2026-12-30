import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tokenLibraryOf, type TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { PdfDocument } from '../../src/book/pdfDocument';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { TOKEN_PICTURE_SIDE } from '../../src/scanJob/book/pictures';
import { BookStore } from '../../src/store/bookStore';
import { TokenWork } from '../../src/tokens/TokenWork';
import { t } from '../../src/i18n';
import { savedTitle } from '../../src/ui/scan/book/BookSaved';
import { atlasDisk, atlasStandIn } from '../support/atlasApi';
import { atlasWith, bookPdf, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { scanInfo } from '../scanJob/scanJobFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { openBook } from './tokenBookRig';
import { draw, importInto } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Valid 24-byte PNG header with non-zero dimensions accepted by Atlas's `standInTokens` check. */
function pngBytes(tag: number): ArrayBuffer {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 500);
  view.setUint32(20, 500);
  bytes[12] = tag & 0xff;
  return bytes.buffer;
}

const PDF = bookPdf('speed-sha', 'Bestiary.pdf', 30);

interface StandInRig {
  readonly stand: ReturnType<typeof atlasStandIn>;
  readonly work: TokenWork;
  readonly store: BookStore;
  readonly disk: ReturnType<typeof memoryAdapter>;
  readonly drawn: { readonly page: number; readonly rect: Crop['rect']; readonly side: number | undefined }[];
  readonly listCalls: string[];
  readonly setRing: (ring: TokenRing | null) => void;
}

/** Opens a `TokenWork` backed by Atlas's real stand-in (`atlasStandInLibrary`) and a real `BookStore`. */
async function openStandInWork(options: { readonly collections?: readonly string[]; readonly ring?: TokenRing | null } = {}): Promise<StandInRig> {
  const diskData = atlasDisk();
  for (const id of options.collections ?? ['c2', 'c3']) {
    diskData.collections.push({ id, name: `Collection ${id}`, systemId: null, statblockRoles: [] });
  }
  const stand = atlasStandIn({ disk: diskData, turn: () => Promise.resolve() });
  await stand.library.read();
  const baseTokens = tokenLibraryOf(stand.api as unknown as Record<string, unknown>);
  if (!baseTokens) throw new Error('Stand-in Atlas produced no token library.');
  let currentRing: TokenRing | null = options.ring === undefined ? baseTokens.ring() : options.ring;
  const listCalls: string[] = [];
  const tokens: TokenLibrary = {
    collections: () => baseTokens.collections(),
    defaultCollection: () => baseTokens.defaultCollection(),
    newCollection: () => baseTokens.newCollection(),
    list: (collectionId) => { listCalls.push(collectionId); return baseTokens.list(collectionId); },
    create: (token) => baseTokens.create(token),
    update: (id, change) => baseTokens.update(id, change),
    remove: (ids) => baseTokens.remove(ids),
    ring: () => currentRing,
  };
  const liveAtlas = atlasWith({ tokens });
  const disk = memoryAdapter();
  const store = new BookStore(disk, 'plugin');
  await store.load();
  const drawn: { readonly page: number; readonly rect: Crop['rect']; readonly side: number | undefined }[] = [];
  let seq = 1;
  const unused = (): Promise<never> => Promise.reject(new Error('unused'));
  const document: PdfDocument = {
    info: scanInfo(30), pageSize: () => ({ width: 612, height: 792 }), pageImage: unused, cachedPageImage: () => null, regionImage: unused,
    picture: (page, rect, side) => { drawn.push({ page, rect, side }); return Promise.resolve(pngBytes(seq++)); },
    pagePicture: unused, pageText: () => Promise.resolve([]), readerPage: unused, readPages: unused, rest: () => undefined, close: () => undefined,
  };
  const work = new TokenWork({
    app: memoryApp().app,
    document,
    pdf: PDF,
    draft: null,
    collectionId: 'c1',
    drafts: store.drafts,
    atlas: { getSnapshot: () => liveAtlas, subscribe: () => () => undefined, templates: () => Promise.resolve([]) },
    unnamed: 'Book',
    unnamedToken: 'Token',
  });
  return { stand, work, store, disk, drawn, listCalls, setRing: (ring) => { currentRing = ring; } };
}

/** Asks for every token again, as the user does from the list of what was imported. */
function again(work: TokenWork): void {
  for (const { id } of work.store.getState().draft?.tokens ?? []) work.book.edit({ type: 'again', kind: 'token', id });
}

function addTokens(work: TokenWork, names: readonly string[]): void {
  names.forEach((name, index) => {
    work.book.edit({ type: 'addToken', name, crop: { page: 1 + (index % 15), rect: [20 + (index % 5) * 40, 30, 120 + (index % 5) * 40, 130] } });
  });
}

describe('fast and incremental token importing', () => {
  it('skips unchanged tokens asked for again with zero pictures drawn, zero Atlas writes, one list call, and no progress flash', async () => {
    const { stand, work, drawn, listCalls } = await openStandInWork();
    addTokens(work, ['Alpha', 'Beta', 'Gamma', 'Delta']);
    await work.book.save();
    const firstImport = work.store.getState().lastImport;
    expect([drawn.length, stand.made.length, work.store.getState().step]).toEqual([4, 4, 'saved']);

    work.book.reopen();
    again(work);
    listCalls.length = 0;
    const savingKinds: string[] = [];
    const unsub = work.store.subscribe((state) => savingKinds.push(state.saving.kind));
    await work.book.save();
    unsub();

    const { step, summary, lastImport } = work.store.getState();
    expect([drawn.length, stand.made.length]).toEqual([4, 4]);
    expect(savingKinds).not.toContain('saving');
    expect(listCalls).toEqual(['c1']);
    expect([step, summary ? savedTitle(summary) : null, lastImport]).toEqual(['saved', t('book.saved.nothing'), firstImport]);
    await work.dispose();
  });

  it('redraws only a moved square at Atlas size, updates a rename without redrawing, and counts only changed work', async () => {
    const { stand, work, drawn } = await openStandInWork();
    addTokens(work, ['Alpha', 'Beta', 'Gamma']);
    await work.book.save();
    expect([drawn.length, stand.made.length]).toEqual([3, 3]);

    work.book.reopen();
    const [alpha, beta] = work.store.getState().draft!.tokens;
    work.book.edit({ type: 'moveToken', id: alpha!.id, rect: [80, 90, 200, 210] });
    work.book.edit({ type: 'renameToken', id: beta!.id, name: 'Beta Prime' });
    work.book.edit({ type: 'addToken', name: 'Delta', crop: { page: 4, rect: [10, 10, 110, 110] } });

    const totals = new Set<number>();
    const unsub = work.store.subscribe((state) => {
      if (state.saving.kind === 'saving') totals.add(state.saving.total);
    });
    const drawnBefore = drawn.length;
    const madeBefore = stand.made.length;
    await work.book.save();
    unsub();

    const newDraws = drawn.slice(drawnBefore);
    const newCalls = stand.made.slice(madeBefore) as Record<string, unknown>[];
    expect(newDraws.map((each) => [each.page, each.side])).toEqual([[1, TOKEN_PICTURE_SIDE], [4, TOKEN_PICTURE_SIDE]]);
    expect([...totals]).toEqual([3]);
    expect(newCalls).toHaveLength(3);
    expect(newCalls.some((call) => 'change' in call && (call.change as Record<string, unknown>).name === 'Beta Prime' && !('image' in (call.change as Record<string, unknown>)))).toBe(true);
    expect(newCalls.some((call) => 'change' in call && 'image' in (call.change as Record<string, unknown>))).toBe(true);
    expect(newCalls.some((call) => call.name === 'Delta' && call.collectionId === 'c1')).toBe(true);
    await work.dispose();
  });

  it('makes a token Atlas lost again once it is asked for, and leaves the others as they are', async () => {
    const { stand, work, drawn } = await openStandInWork();
    addTokens(work, ['One', 'Two', 'Three']);
    await work.book.save();
    const before = work.store.getState().draft!.library;
    await stand.api.libraryTokens.remove([before[1]!.tokenId]);

    work.book.reopen();
    // One the user took out of Atlas stays out while others are imported.
    await work.book.save();
    expect(stand.made).toHaveLength(3);
    work.book.reopen();
    again(work);
    const totals = new Set<number>();
    const unsub = work.store.subscribe((state) => {
      if (state.saving.kind === 'saving') totals.add(state.saving.total);
    });
    const drawnBefore = drawn.length;
    const madeBefore = stand.made.length;
    await work.book.save();
    unsub();

    const after = work.store.getState().draft!.library;
    expect([drawn.length - drawnBefore, stand.made.length - madeBefore, [...totals]]).toEqual([1, 1, [1]]);
    expect([after[0]?.tokenId, after[2]?.tokenId]).toEqual([before[0]?.tokenId, before[2]?.tokenId]);
    expect(after[1]?.tokenId).not.toBe(before[1]?.tokenId);
    await work.dispose();
  });

  it('redraws when Atlas ring geometry changes and keeps legacy drafts without a recorded ring unchanged', async () => {
    const ringA: TokenRing = { opening: { x: 0.5, y: 0.5, radius: 0.42 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } };
    const ringB: TokenRing = { opening: { x: 0.5, y: 0.46, radius: 0.36 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } };
    const { stand, work, drawn, setRing } = await openStandInWork({ ring: ringA });
    addTokens(work, ['One', 'Two']);
    await work.book.save();
    expect([drawn.length, stand.made.length]).toEqual([2, 2]);

    work.book.reopen();
    again(work);
    await work.book.save();
    expect([drawn.length, stand.made.length]).toEqual([2, 2]);

    setRing(ringB);
    work.book.reopen();
    again(work);
    await work.book.save();
    expect([drawn.length, stand.made.length]).toEqual([4, 4]);

    // Legacy draft written before `made.ring` existed is left alone when re-imported.
    const legacy = work.store.getState().draft!.library.map((entry) => ({
      ...entry,
      made: { art: entry.made.art, name: entry.made.name, statblockPath: entry.made.statblockPath },
    }));
    work.book.edit({ type: 'recordSaved', saved: [], library: legacy });
    work.book.reopen();
    again(work);
    await work.book.save();
    expect([drawn.length, stand.made.length]).toEqual([4, 4]);
    await work.dispose();
  });

  it('completes an import without relying on setTimeout even when timers never fire', async () => {
    const { stand, work } = await openStandInWork();
    addTokens(work, Array.from({ length: 12 }, (_, index) => `Timerless ${index + 1}`));
    await work.book.flush();

    const stalled = vi.spyOn(window, 'setTimeout').mockImplementation((() => 0) as unknown as typeof window.setTimeout);
    try {
      await work.book.save();
    } finally {
      stalled.mockRestore();
    }
    expect([work.store.getState().step, stand.made.length]).toEqual(['saved', 12]);
    await work.dispose();
  });

  it('keeps Draft writes, books.json writes, and Atlas list calls bounded for a 40-token import', async () => {
    const { stand, work, disk, listCalls } = await openStandInWork();
    addTokens(work, Array.from({ length: 40 }, (_, index) => `Batch ${index + 1}`));
    await work.book.flush();

    let draftWrites = 0;
    let catalogueWrites = 0;
    const origWrite = disk.write.bind(disk);
    disk.write = (path, content) => {
      if (path.includes('/drafts/')) draftWrites++;
      if (path.endsWith('/books.json') || path.endsWith('/books.json.tmp')) catalogueWrites++;
      return origWrite(path, content);
    };
    listCalls.length = 0;

    await work.book.save();

    expect(stand.made).toHaveLength(40);
    // 1 batched pending write + ceil(40 / 16) = 3 library batch flushes + 1 final savedAll flush.
    expect(draftWrites).toBeLessThanOrEqual(6);
    expect(catalogueWrites).toBeLessThanOrEqual(2);
    // Before the first token, and as it ends, to know them again for an undo.
    expect(listCalls).toEqual(['c1', 'c1']);
    await work.dispose();
  });

  it('recovers deterministically from a mid-batch crash with duplicate token names', async () => {
    const atlas = atlasTokens(new Map());
    const disk = memoryAdapter();
    let cutHit: () => void = () => undefined;
    const hit = new Promise<void>((resolve) => { cutHit = resolve; });
    let guardsCreated = 0;
    const cutting: TokenLibrary = {
      ...atlas,
      create: async (token) => {
        if (token.name === 'Guard') {
          guardsCreated++;
          if (guardsCreated === 2) {
            cutHit();
            return new Promise(() => undefined);
          }
        }
        return atlas.create(token);
      },
    };
    const { app } = appWithPictures(memoryApp());
    const before = await openBook({ library: cutting, app, disk });
    const work = before.job.open();
    draw(work, 'Guard', 'Guard', 'Scout');
    await work.book.flush();
    void importInto(work, 'c1');
    await hit;

    const snapshot = memoryAdapter();
    for (const [path, text] of disk.files) snapshot.files.set(path, text);
    const after = await openBook({ library: atlas, app, disk: snapshot });
    await importInto(after.job.open(), 'c1');
    await after.sessions.dispose();

    const names = [...atlas.held.values()].filter((token) => token.collectionId === 'c1').map((token) => token.name).sort();
    expect(names).toEqual(['Guard', 'Guard', 'Scout']);
  });
});
