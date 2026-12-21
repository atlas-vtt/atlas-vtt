import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookProvider } from '../../src/atlas/bookProvider';
import { FolderWatch, SETTLE_MS } from '../../src/library/folderWatch';
import { pdfVault } from '../library/librarySupport';
import { settingsWith, watchVaultStandIn } from '../library/watchSupport';
import { atlasWith, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, storeOn } from '../scanJob/scanJobFixtures';
import { bytes, importerRig, pdfApp, pdfWorkers, vaultFile } from '../support/importerRig';
import { unloadAfterTest } from '../support/unloadAfterTest';
import type { AtlasBooks } from '../../src/atlas/atlasBooks';
import { atlasBooks, COLLECTIONS } from '../atlas/bookSyncSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

/** The importer as `main.ts` puts it together, watching `Books` for collection `c1` (or `collectionId`), over PDFs whose bytes are their hashes; with `held`, Atlas holds them. */
async function watchedImporter(files: Record<string, string>, { collectionId = 'c1', held = null }: { collectionId?: string; held?: AtlasBooks | null } = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.useFakeTimers();
  const pdfs = new Map(Object.entries(files));
  const library = pdfVault(files);
  const vault = watchVaultStandIn(Object.keys(files), files);
  const atlas = atlasSource(atlasWith({ views: { overlayHost: async () => null }, ...(held ? { books: held, tokens: COLLECTIONS } : {}) }));
  const rig = importerRig({ app: pdfApp(pdfs, async (path) => bytes(pdfs.get(path) ?? '')), store: storeOn(memoryAdapter()), workers: pdfWorkers((_sha256, answer) => answer()), vault: library, atlas, stampOf: () => null });
  unloadAfterTest(rig.importer, rig.library, rig.sessions);
  const shown = vi.spyOn(rig.importer.bookOverlay, 'show').mockResolvedValue(undefined);
  const settings = await settingsWith({ watch: { folders: [{ path: 'Books', collectionId }] } });
  await rig.library.load();
  const watch = new FolderWatch({
    vault,
    watch: { getSnapshot: () => settings.getSnapshot().watch, subscribe: settings.subscribe, followMove: (from, to) => settings.followMove(from, to), passOver: (stamp) => settings.passOver(stamp), gone: (path) => settings.gone(path) },
    knownPaths: () => rig.library.pdfPaths(),
    add: (path, collectionId) => rig.importer.addWatched(vaultFile(path), collectionId),
    onForget: rig.library.onForget,
  });
  const stop = watch.start();
  const put = (path: string, sha256: string): void => {
    pdfs.set(path, sha256);
    library.add(path, sha256);
    vault.put(path, 100, sha256);
  };
  const remove = (path: string): void => {
    pdfs.delete(path);
    library.remove(path);
    vault.remove(path);
  };
  const books = (): (string | boolean | null)[][] => rig.library.getSnapshot().books.map((book) => [book.sha256, book.collectionId, book.pdf.kind, book.unopened]).sort();
  const settle = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 10);
    await vi.waitFor(() => expect(rig.importer.adds.getSnapshot()).toEqual([]));
  };
  return { ...rig, settings, shown, put, remove, books, settle, stop, vault, provider: bookProvider(rig.importer) };
}

describe('the PDFs of a watched folder', () => {
  it('become new books of the folder\'s collection, none opened, each listed while it is added', async () => {
    const world = await watchedImporter({ 'Books/Book A.pdf': A, 'Books/Deep/Book B.pdf': B });
    const listed = new Set<string>();
    world.provider.subscribe(() => world.provider.pending().forEach((add) => listed.add(`${add.name} in ${add.collectionId}`)));
    await world.settle();
    expect([...listed].sort()).toEqual(['Book A in c1', 'Book B in c1']);
    expect(world.books()).toEqual([[A, 'c1', 'vault', true], [B, 'c1', 'vault', true]]);
    expect(world.shown).not.toHaveBeenCalled();
  });

  it('keep their books, bookmarks and all, when one leaves the vault, which goes missing, and when the folder is watched no more', async () => {
    const world = await watchedImporter({ 'Books/Book A.pdf': A, 'Books/Book B.pdf': B });
    await world.settle();
    world.remove('Books/Book A.pdf');
    await vi.waitFor(() => expect(world.books()[0]?.[2]).toBe('missing'));
    world.settings.unwatchFolder('Books');
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 10);
    expect(world.books()).toEqual([[A, 'c1', 'missing', true], [B, 'c1', 'vault', true]]);
  });

  it('are no second book where a PDF put there is a copy of a book\'s, which stays in its collection', async () => {
    const world = await watchedImporter({ 'Books/Book A.pdf': A });
    await world.settle();
    await world.library.place(A, 'c9');
    world.put('Books/Copy of A.pdf', A);
    await world.settle();
    expect(world.books().map(([sha256, collectionId]) => [sha256, collectionId])).toEqual([[A, 'c9']]);
  });

  it('go to Atlas in the folder\'s collection from the first, never shown a moment in the default one', async () => {
    const books = atlasBooks();
    const world = await watchedImporter({ 'Books/Book A.pdf': A }, { collectionId: 'c2', held: books });
    const stop = world.sync.start();
    await world.settle();
    await vi.waitFor(() => expect(books.held.get(A)?.collectionId).toBe('c2'));
    stop();
    expect([...new Set(books.upserts.filter((each) => each.id === A).map((each) => each.collectionId))]).toEqual(['c2']);
  });

  it('stay forgotten where the user forgot their book and the file is only written to, and come back with other content', async () => {
    const world = await watchedImporter({ 'Books/Book A.pdf': A });
    await world.settle();
    await world.importer.forgetBook(A);
    world.vault.touch('Books/Book A.pdf');
    await world.settle();
    expect(world.books()).toEqual([]);
    world.put('Books/Book A.pdf', B);
    await world.settle();
    expect(world.books().map(([sha256]) => sha256)).toEqual([B]);
  });
});
