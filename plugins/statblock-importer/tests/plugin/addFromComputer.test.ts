import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { bookProvider } from '../../src/atlas/bookProvider';
import type { ReaderAction } from '../../src/read/readerRecord';
import { makeBook } from '../fixtures/pdf/makeBook';
import { Notice } from '../mocks/obsidian';
import { diskWorld, sha256 } from '../support/diskWorld';
import { vaultFile } from '../support/importerRig';

const BOOKS = 'atlas-vtt/collections/c1/books';

/** A PDF on the computer as a drop or the file dialog hands it in. */
const computerPdf = (bytes: Uint8Array, name = 'Wardens Guide.pdf'): File => new File([bytes.slice()], name, { type: 'application/pdf' });

/** A PDF whose reading stops after its first part, as a file on a disk that was taken away does. */
function cutOff(bytes: Uint8Array): File {
  const file = computerPdf(new Uint8Array([...bytes, ...new Uint8Array(3 * 1024 * 1024)]));
  const slice = File.prototype.slice;
  return Object.assign(file, {
    slice: (start?: number, end?: number): Blob => {
      if ((start ?? 0) > 0) return Object.assign(new Blob(), { arrayBuffer: () => Promise.reject(new Error('The disk was taken away.')) });
      return slice.call(file, start, end);
    },
  });
}

describe('PDF access across Obsidian installers', () => {
  it.each([true, false])('opens an existing vault PDF without getBuiltinModule (require available: %s)', async (hasRequire) => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    const file = vaultFile("Books/Dropbox (Games)/GM's guide.pdf");
    world.write(file.path, bytes);
    const read = vi.spyOn(world.importer.app.vault, 'readBinary');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'require');
    const builtin = process.getBuiltinModule;
    Reflect.set(process, 'getBuiltinModule', undefined);
    Reflect.set(globalThis, 'require', hasRequire ? createRequire(import.meta.url) : undefined);
    try {
      await world.importer.addBook(file, 'c1');
      expect(world.library.getSnapshot().books.map((book) => book.sha256)).toEqual([sha256(bytes)]);
      expect(read).toHaveBeenCalledTimes(hasRequire ? 0 : 1);
      if (hasRequire) {
        await world.importer.addBook(computerPdf(bytes), 'c2');
        expect(world.library.getSnapshot().books.map((book) => book.collectionId)).toEqual(['c2']);
      }
    } finally {
      process.getBuiltinModule = builtin;
      if (original) Object.defineProperty(globalThis, 'require', original);
      else Reflect.deleteProperty(globalThis, 'require');
    }
  });

  it('keeps the vault location if a listed book cannot be read on this device', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    const file = vaultFile('Books/Guide.pdf');
    world.write(file.path, bytes);
    await world.importer.addBook(file, 'c1');
    const next = await world.restart();
    const search = vi.spyOn(next.library, 'lookAgain');
    Reflect.set(next.importer.app.vault.adapter, 'getFullPath', () => path.join(world.dir, 'offline.pdf'));
    expect(await next.importer.openBook(sha256(bytes))).toBeNull();
    expect(search).not.toHaveBeenCalled();
    expect(next.library.getSnapshot().books[0]?.pdf).toEqual({ kind: 'vault', path: file.path });
  });

  it('names the vault PDF that disappeared before the worker could open it', async () => {
    Notice.shown.length = 0;
    const world = await diskWorld();
    await world.importer.addBook(vaultFile('Books/Lost.pdf'), 'c1');
    expect(Notice.shown).toEqual([expect.stringContaining('Lost.pdf')]);
  });
});

describe('a PDF from outside the vault added on Atlas\'s Books tab', () => {
  it('is copied into the vault beside its collection\'s files under its name, numbered where it is taken, and is a vault book from then on', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    world.write(`${BOOKS}/Wardens Guide.pdf`, new TextEncoder().encode('%PDF another'));
    const heard: (number | null)[] = [];
    const provider = bookProvider(world.importer);
    provider.subscribe(() => heard.push(provider.pending()[0]?.progress ?? null));
    await world.importer.addBook(computerPdf(bytes), 'c1');
    expect(world.files(BOOKS)).toEqual(['Wardens Guide 1.pdf', 'Wardens Guide.pdf']);
    expect(sha256(readFileSync(path.join(world.dir, BOOKS, 'Wardens Guide 1.pdf')))).toBe(sha256(bytes));
    const kept = { kind: 'vault', path: `${BOOKS}/Wardens Guide 1.pdf` };
    expect(world.library.getSnapshot().books.map((each) => [each.pdf, each.collectionId])).toEqual([[kept, 'c1']]);
    const next = await world.restart();
    await vi.waitFor(() => expect(next.library.getSnapshot().books.map((each) => [each.pdf, each.collectionId])).toEqual([[kept, 'c1']]));
    // The copy is a step of the add's card, which goes on from there.
    expect(heard.some((progress) => progress !== null && progress > 0 && progress <= 0.5)).toBe(true);
  });

  it('that is a PDF the vault holds as a book already is not copied again', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    world.write('Books/Wardens Guide.pdf', bytes);
    await world.importer.addBook(vaultFile('Books/Wardens Guide.pdf'), 'c2');
    await world.importer.addBook(computerPdf(bytes, 'Copy.pdf'), 'c1');
    expect([world.files(BOOKS), world.library.getSnapshot().books.map((each) => [each.pdf, each.collectionId])]).toEqual([[], [[{ kind: 'vault', path: 'Books/Wardens Guide.pdf' }, 'c1']]]);
  });

  it('that cannot be opened leaves no copy, and says it could not be added and why', async () => {
    Notice.shown.length = 0;
    const world = await diskWorld();
    await world.importer.addBook(computerPdf(new TextEncoder().encode('%PDF-1.4\n%%EOF\n'), 'Damaged.pdf'), 'c1');
    expect([world.files(BOOKS), world.library.getSnapshot().books]).toEqual([[], []]);
    expect(Notice.shown).toEqual([expect.stringMatching(/^Damaged\.pdf could not be added: /)]);
  });

  it('whose copy is cut off leaves no file, not even a hidden one, no book, and says it could not be added', async () => {
    Notice.shown.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const world = await diskWorld();
    await world.importer.addBook(cutOff((await makeBook()).bytes), 'c1');
    expect([world.files(BOOKS), world.library.getSnapshot().books, world.importer.adds.getSnapshot()]).toEqual([[], [], []]);
    expect(Notice.shown).toEqual(['Wardens Guide.pdf could not be added: it could not be copied into the vault.']);
  });
});

describe('a PDF from outside the vault whose add gives up once it was copied', () => {
  it('leaves no copy where Obsidian does not show the copy in time, and says it could not be added', async () => {
    Notice.shown.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const world = await diskWorld();
    const { bytes } = await makeBook();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.spyOn(world.importer.app.vault, 'getFileByPath').mockReturnValue(null);
      const adding = world.importer.addBook(computerPdf(bytes), 'c1');
      await vi.waitFor(() => expect(world.files(BOOKS)).toEqual(['Wardens Guide.pdf']));
      await vi.advanceTimersByTimeAsync(10_000);
      await adding;
    } finally {
      vi.useRealTimers();
    }
    expect([world.files(BOOKS), world.library.getSnapshot().books]).toEqual([[], []]);
    expect(Notice.shown).toEqual(['Wardens Guide.pdf could not be added: it could not be copied into the vault.']);
  });

  it('leaves no copy where the user forgot the book while it was added', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    const off = world.sessions.subscribe(() => {
      if (!world.sessions.forBook(sha256(bytes))) return;
      off();
      void world.importer.forgetBook(sha256(bytes));
    });
    await world.importer.addBook(computerPdf(bytes), 'c1');
    await vi.waitFor(() => expect([world.files(BOOKS), world.library.getSnapshot().books]).toEqual([[], []]));
  });
});

describe('a PDF from outside the vault whose name is in decomposed form, as a Mac may hand it in', () => {
  it('is added as a book, at the path Obsidian lists its copy under', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    await world.importer.addBook(computerPdf(bytes, 'Grimoire \u00c9t\u00e9.pdf'.normalize('NFD')), 'c1');
    const path = `${BOOKS}/Grimoire \u00c9t\u00e9.pdf`;
    expect([world.files(BOOKS), world.library.getSnapshot().books.map((each) => each.pdf)]).toEqual([['Grimoire \u00c9t\u00e9.pdf'], [{ kind: 'vault', path }]]);
  });
});

describe('a PDF from outside the vault opened as a book from the file menu or the command', () => {
  it('is read where it lies, and the library keeps no book of it past the session where nothing of it was read', async () => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    await world.importer.openFiles([computerPdf(bytes)]);
    expect([world.files('atlas-vtt'), world.library.getSnapshot().books.map((each) => each.pdf)]).toEqual([[], [{ kind: 'session' }]]);
    const next = await world.restart();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(next.library.getSnapshot().books).toEqual([]);
  });

  const marks: readonly [string, ReaderAction, Record<string, unknown>][] = [
    ['bookmarked', { type: 'toggleBookmark', page: 1 }, { bookmarks: [1] }],
    ['highlighted', { type: 'highlight', highlight: { id: 'h1', page: 1, rects: [[10, 10, 90, 20]], text: 'a line', color: 'yellow', createdAt: 1 } }, { highlights: [expect.objectContaining({ id: 'h1' })] }],
  ];

  it.each(marks)('that the user %s stays after a restart, shown missing, with its mark', async (_mark, action, kept) => {
    const world = await diskWorld();
    const { bytes } = await makeBook();
    await world.importer.openFiles([computerPdf(bytes)]);
    world.sessions.forBook(sha256(bytes))?.reader.edit(action);
    // The plugin unloads as Obsidian closes: what the reader holds is written.
    await world.library.dispose(world.sessions.dispose());
    const next = await world.restart();
    await vi.waitFor(() => expect(next.library.getSnapshot().books.map((each) => each.pdf.kind)).toEqual(['missing']));
    const record = [...world.kept].find(([file]) => file.endsWith(`/reader/${sha256(bytes)}.json`))?.[1];
    expect(JSON.parse(record ?? 'null')).toMatchObject(kept);
  });
});
