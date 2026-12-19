import { describe, expect, it, vi } from 'vitest';
import { newReaderRecord } from '../../src/read/readerRecord';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { BookStore } from '../../src/store/bookStore';
import { makeBook } from '../fixtures/pdf/makeBook';
import { Notice } from '../mocks/obsidian';
import { memoryAdapter } from '../scanJob/scanFixtures';
import { PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { diskWorld, sha256, type DiskWorld } from '../support/diskWorld';
import { vaultFile } from '../support/importerRig';

const PDF = 'Books/Wardens Guide.pdf';

/** A vault book whose own files are `files` (by their paths in the importer's folder) before it is opened; resolves with its hash once it is shown. */
async function openWith(files: (sha: string) => Readonly<Record<string, string>>): Promise<{ world: DiskWorld; sha: string }> {
  const world = await diskWorld();
  const { bytes } = await makeBook();
  const sha = sha256(bytes);
  world.write(PDF, bytes);
  for (const [file, text] of Object.entries(files(sha))) world.kept.set(`${PLUGIN_DIR}/${file}`, text);
  Notice.shown.length = 0;
  await world.importer.openVaultPdf(vaultFile(PDF));
  return { world, sha };
}

const newer = (sha: string): string => JSON.stringify({ version: 2, pdf: { sha256: sha }, marks: [{ page: 3 }] });
const cutOff = (sha: string): string => JSON.stringify({ ...newReaderRecord({ sha256: sha, fileName: 'Wardens Guide.pdf', pageCount: 3, vaultPath: PDF, byteLength: null, firstPage: null }), bookmarks: [1] }).slice(0, 60);

describe('a book\'s own file that cannot be read', () => {
  it.each([['a newer version wrote', newer], ['a sync cut off', cutOff]])('is kept aside, not written over, as a reader record %s, and the book opens on a new one', async (_why, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { world, sha } = await openWith((each) => ({ [`reader/${each}.json`]: text(each) }));
    expect(world.kept.get(`${PLUGIN_DIR}/reader/${sha}.unreadable.json`)).toBe(text(sha));
    expect(JSON.parse(world.kept.get(`${PLUGIN_DIR}/reader/${sha}.json`) ?? 'null')).toMatchObject({ version: 1, bookmarks: [] });
    expect(Notice.shown).toEqual(['The bookmarks and highlights of Wardens Guide could not be read, perhaps written by a newer version of the importer. They were kept aside, and the book opens without them.']);
  });

  it('is kept aside under a number where one is aside already, and goes with the rest as the book is forgotten', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { world, sha } = await openWith((each) => ({ [`reader/${each}.json`]: newer(each), [`reader/${each}.unreadable.json`]: 'set aside before' }));
    expect([world.kept.get(`${PLUGIN_DIR}/reader/${sha}.unreadable.json`), world.kept.get(`${PLUGIN_DIR}/reader/${sha}.unreadable-1.json`)]).toEqual(['set aside before', newer(sha)]);
    await world.importer.forgetBook(sha);
    expect([...world.kept.keys()].filter((path) => path.includes(sha))).toEqual([]);
  });

  it('is kept aside, not written over, as a draft a newer version wrote, and the user is told', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { world, sha } = await openWith((each) => ({ [`drafts/${each}.json`]: newer(each) }));
    expect(world.kept.get(`${PLUGIN_DIR}/drafts/${sha}.unreadable.json`)).toBe(newer(sha));
    expect(world.kept.has(`${PLUGIN_DIR}/drafts/${sha}.json`)).toBe(false);
    expect(Notice.shown).toEqual(['The draft of Wardens Guide could not be read, perhaps written by a newer version of the importer. It was kept aside, and the book opens without it.']);
  });
});

describe('a reader record with fields this version does not know', () => {
  it('keeps them through the reader\'s next write', async () => {
    const shelf = { color: 'teal', order: [3, 1] };
    const record = (sha: string): string => JSON.stringify({ ...newReaderRecord(draftPdfOf({ sha256: sha, pageCount: 3, byteLength: 0, pages: [] } as never, 'Wardens Guide.pdf', { kind: 'vault', path: PDF })), shelf });
    const { world, sha } = await openWith((each) => ({ [`reader/${each}.json`]: record(each) }));
    world.sessions.forBook(sha)?.reader.edit({ type: 'toggleBookmark', page: 2 });
    await world.library.dispose(world.sessions.dispose());
    expect(JSON.parse(world.kept.get(`${PLUGIN_DIR}/reader/${sha}.json`) ?? 'null')).toMatchObject({ version: 1, bookmarks: [2], shelf });
    expect(Notice.shown).toEqual([]);
  });
});

describe('the books\' catalogue that cannot be read', () => {
  it('is kept aside before the catalogue made from the books\' files is written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const disk = memoryAdapter();
    const text = JSON.stringify({ version: 2, books: [{ pdf: { sha256: 'a'.repeat(64) }, shelf: 'top' }] });
    disk.files.set(`${PLUGIN_DIR}/books.json`, text);
    const store = new BookStore(disk, PLUGIN_DIR);
    expect(await store.load()).toBe(true);
    expect([disk.files.get(`${PLUGIN_DIR}/books.unreadable.json`), JSON.parse(disk.files.get(`${PLUGIN_DIR}/books.json`) ?? 'null')]).toEqual([text, { version: 1, books: [] }]);
  });
});
