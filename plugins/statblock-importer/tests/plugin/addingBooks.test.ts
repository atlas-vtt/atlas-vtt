import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookProvider } from '../../src/atlas/bookProvider';
import { catalogueText, isUnopened, parseCatalogue } from '../../src/store/bookEntry';
import { pdfVault } from '../library/librarySupport';
import { atlasWith, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, storeOn } from '../scanJob/scanJobFixtures';
import { bytes, importerRig, pdfApp, pdfWorkers, vaultFile } from '../support/importerRig';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { Notice } from '../mocks/obsidian';
import { KEEP_OPEN_MS } from '../../src/plugin/bookRests';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => vi.restoreAllMocks());

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);
const pathOf = (sha256: string): string => `Books/Book ${sha256.slice(0, 1).toUpperCase()}.pdf`;

/**
 * The importer as `main.ts` puts it together over PDFs whose bytes are their hashes; a PDF's opening answers only when
 * the test says, and `read` counts every PDF read. A PDF at a path of `broken` cannot be read.
 */
function importerOver(hashes: readonly string[], broken: readonly string[] = [], blank: readonly string[] = []) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const pdfs = new Map(hashes.map((sha256) => [pathOf(sha256), sha256]));
  const read = vi.fn(async (path: string) => {
    if (broken.includes(path)) throw new Error('The disk could not be read.');
    return bytes(pdfs.get(path) ?? '');
  });
  const answers: (() => void)[] = [];
  const workers = pdfWorkers((_sha256, answer) => answers.push(answer), (sha256) => (blank.includes(sha256) ? 0 : 8));
  const store = storeOn(memoryAdapter());
  const atlas = atlasSource(atlasWith({ views: { overlayHost: async () => null } }));
  const rig = importerRig({ app: pdfApp(pdfs, read), store, workers, vault: pdfVault(Object.fromEntries(pdfs)), atlas, stampOf: () => null });
  unloadAfterTest(rig.importer, rig.library, rig.sessions);
  const shown = vi.spyOn(rig.importer.bookOverlay, 'show').mockResolvedValue(undefined);
  const provider = bookProvider(rig.importer);
  /** Lets every PDF asked for so far open. */
  const open = async (): Promise<void> => {
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    for (const answer of answers.splice(0)) answer();
  };
  return { ...rig, store, read, workers, shown, provider, open };
}

const unopened = (rig: ReturnType<typeof importerOver>, sha256: string): boolean | undefined => rig.library.getSnapshot().books.find((book) => book.sha256 === sha256)?.unopened;

describe('a PDF added on Atlas\'s Books tab', () => {
  it('is listed from the moment it is asked for, before a byte of it is read, and no more once its book is in the library', async () => {
    const rig = importerOver([A]);
    const told: unknown[] = [];
    rig.provider.subscribe(() => told.push(rig.provider.pending().map(({ progress, bookId, aspect }) => [progress, bookId, aspect])));
    const added = rig.importer.addBook(vaultFile(pathOf(A)), 'c1');
    expect(rig.provider.pending()).toEqual([{ key: expect.any(String), name: 'Book A', collectionId: 'c1', progress: null, bookId: null, aspect: null }]);
    expect(rig.read).not.toHaveBeenCalled();
    await rig.open();
    await added;
    expect(rig.provider.pending()).toEqual([]);
    // Waiting its turn, under way, its PDF open with its cover's shape, its cover drawn: the steps it went through, as Atlas heard them.
    const shape = 600 / 800;
    expect(told.filter((each, index) => JSON.stringify(each) !== JSON.stringify(told[index - 1]))).toEqual([[[null, null, null]], [[0, null, null]], [[0.85, A, shape]], [[0.95, A, shape]], []]);
    expect(rig.library.getSnapshot().books.map((book) => [book.sha256, book.collectionId])).toEqual([[A, 'c1']]);
  });

  it('is not opened, and is new until it is first shown, however it is shown', async () => {
    const rig = importerOver([A]);
    const added = rig.importer.addBook(vaultFile(pathOf(A)), 'c1');
    await rig.open();
    await added;
    expect(rig.shown).not.toHaveBeenCalled();
    expect([unopened(rig, A), rig.provider.status(A)?.unopened]).toEqual([true, true]);
    await rig.importer.openAt(A, 'page=2');
    expect([unopened(rig, A), rig.provider.status(A)?.unopened]).toEqual([false, undefined]);
    await vi.waitFor(() => expect(rig.store.entry(A)?.openedAt).toEqual(expect.any(Number)));
  });

  it('leaves no card and no book where its PDF cannot be read', async () => {
    Notice.shown.length = 0;
    const rig = importerOver([A], [pathOf(A)]);
    const added = rig.importer.addBook(vaultFile(pathOf(A)), 'c1');
    expect(rig.provider.pending()).toHaveLength(1);
    await added;
    expect([rig.provider.pending(), rig.library.getSnapshot().books]).toEqual([[], []]);
    expect(Notice.shown).toEqual([expect.stringContaining('Book A.pdf')]);
  });

  it('that cannot be opened, or is no PDF, says the book could not be added and why', async () => {
    Notice.shown.length = 0;
    const rig = importerOver([A], [], [A]);
    const added = rig.importer.addBook(vaultFile(pathOf(A)), 'c1');
    await rig.open();
    await added;
    await rig.importer.addBook(new File(['notes'], 'Notes.txt', { type: 'text/plain' }), 'c1');
    expect(Notice.shown).toEqual(['Book A.pdf could not be added: it is not a PDF.', 'Notes.txt could not be added: it is not a PDF.']);
  });

  it('is listed beside every other add asked for at once, and added after the one before it ended', async () => {
    const rig = importerOver([A, B, C]);
    const adds = [A, B, C].map((sha256) => rig.importer.addBook(vaultFile(pathOf(sha256)), 'c1'));
    expect(rig.provider.pending().map((add) => [add.name, add.progress])).toEqual([['Book A', null], ['Book B', null], ['Book C', null]]);
    await vi.waitFor(() => expect(rig.provider.pending()[0]?.progress).toBe(0));
    for (const sha256 of [A, B, C]) {
      await rig.open();
      expect(rig.workers.opened.map((each) => each.sha256)).toContain(sha256);
      expect(rig.workers.opened).toHaveLength([A, B, C].indexOf(sha256) + 1);
    }
    await Promise.all(adds);
    expect([rig.provider.pending(), rig.library.getSnapshot().books.length, rig.shown.mock.calls.length]).toEqual([[], 3, 0]);
  });
});

describe('a book added and not shown', () => {
  afterEach(() => vi.useRealTimers());

  it('lets its PDF\'s worker go once it has rested as long as a book no view shows', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = importerOver([A]);
    const added = rig.importer.addBook(vaultFile(pathOf(A)), 'c1');
    await rig.open();
    await added;
    expect(rig.workers.opened.map((each) => each.released)).toEqual([false]);
    vi.advanceTimersByTime(KEEP_OPEN_MS);
    expect(rig.workers.opened.map((each) => each.released)).toEqual([true]);
  });

  it('lets go of each worker of a watched folder\'s PDFs, one rest after each add', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = importerOver([A, B, C]);
    const added = Promise.all([A, B, C].map((sha256) => rig.importer.addWatched(vaultFile(pathOf(sha256)), 'c1')));
    for (const _each of [A, B, C]) await rig.open();
    await added;
    expect(rig.workers.opened.map((each) => [each.sha256, each.released])).toEqual([[A, false], [B, false], [C, false]]);
    vi.advanceTimersByTime(KEEP_OPEN_MS);
    expect(rig.workers.opened.map((each) => [each.sha256, each.released])).toEqual([[A, true], [B, true], [C, true]]);
  });
});

describe('a PDF opened from the file menu or the command', () => {
  it('opens its book, which is no new book then', async () => {
    const rig = importerOver([A]);
    const opening = rig.importer.openVaultPdf(vaultFile(pathOf(A)));
    await rig.open();
    await opening;
    expect(rig.shown.mock.calls.map(([sha256]) => sha256)).toEqual([A]);
    expect(unopened(rig, A)).toBe(false);
  });
});

describe('a book\'s entry', () => {
  it('kept before it said when the book was first opened counts as opened, so no library turns new at once', () => {
    const entry = { pdf: { sha256: A, fileName: 'Book A.pdf', vaultPath: pathOf(A), byteLength: 4, pageCount: 8, firstPage: null }, collectionId: null, addedAt: 1, workedAt: 2, progress: { kind: 'unread' } };
    const read = (fields: Record<string, unknown>): boolean => isUnopened(parseCatalogue(JSON.stringify({ version: 1, books: [{ ...entry, ...fields }] }))?.get(A));
    expect([read({}), read({ openedAt: 'never' }), read({ openedAt: 5 }), read({ openedAt: null })]).toEqual([false, false, false, true]);
    const kept = parseCatalogue(JSON.stringify({ version: 1, books: [{ ...entry, openedAt: null }] }));
    expect(kept && isUnopened(parseCatalogue(catalogueText(kept))?.get(A))).toBe(true);
  });
});
