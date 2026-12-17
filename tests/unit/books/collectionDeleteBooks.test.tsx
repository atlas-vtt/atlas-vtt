// @vitest-environment jsdom
import type { App } from 'obsidian';
import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { followCollections, renameBookTo, setTagsOfBooks, takeBook } from '../../../src/app/books/libraryBooks';
import { useTagsAndCollections } from '../../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** Where a book's PDF is: in the folder of Monsters, deleted; of Beasts, deleted with it in some cases; outside both; nowhere in the vault. */
type Pdf = 'in Monsters' | 'in Beasts' | 'outside' | 'missing' | 'none';

const PATHS: Record<Exclude<Pdf, 'none'>, string> = {
  'in Monsters': 'atlas-vtt/collections/Monsters/Books',
  'in Beasts': 'atlas-vtt/collections/Beasts/Books',
  outside: 'Books',
  missing: 'Lost',
};

const pdfOf = (pdf: Pdf, index: number): string | null => (pdf === 'none' ? null : `${PATHS[pdf]}/Book ${index}.pdf`);

const ONE = 'Every scene, map, token and encounter in it moves to the trash.';
const TWO = 'Every scene, map, token and encounter in them moves to the trash.';

/** Every case of what the confirmation says of the books in Monsters, deleted alone or with Beasts. */
const CASES: readonly (readonly [string, readonly Pdf[], readonly string[], string])[] = [
  ['one book, its PDF outside', ['outside'], ['Monsters'], '1 book is forgotten, with what was read from it. Its PDF stays in the vault.'],
  ['one book, its PDF in the collection\'s folder', ['in Monsters'], ['Monsters'], '1 book is forgotten, with what was read from it. Its PDF is in the collection\'s folder and moves to the trash with it.'],
  ['one book, its PDF in the folder of a collection that stays', ['in Beasts'], ['Monsters'], '1 book is forgotten, with what was read from it. Its PDF stays in the vault.'],
  ['one book with no PDF path, dropped from outside the vault', ['none'], ['Monsters'], '1 book is forgotten, with what was read from it.'],
  ['one book whose PDF is no longer in the vault', ['missing'], ['Monsters'], '1 book is forgotten, with what was read from it.'],
  ['several books, all PDFs outside', ['outside', 'outside', 'none'], ['Monsters'], '3 books are forgotten, with what was read from them. Their PDFs stay in the vault.'],
  ['several books, all PDFs in the collection\'s folder', ['in Monsters', 'in Monsters', 'none'], ['Monsters'], '3 books are forgotten, with what was read from them. Their PDFs are in the collection\'s folder and move to the trash with it.'],
  ['several books, PDFs in the folders of two collections deleted', ['in Monsters', 'in Beasts'], ['Monsters', 'Beasts'], '2 books are forgotten, with what was read from them. Their PDFs are in the collection\'s folder and move to the trash with it.'],
  ['several books, only some PDFs in the collection\'s folder', ['in Monsters', 'outside', 'outside'], ['Monsters'], '3 books are forgotten, with what was read from them. Their PDFs in the collection\'s folder move to the trash with it, the others stay in the vault.'],
  ['several books, none with a PDF in the vault', ['none', 'missing'], ['Monsters'], '2 books are forgotten, with what was read from them.'],
];

function reader(): BookProvider {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

/** A library whose collection Monsters holds one book for each of `pdfs`, the PDF where it says. */
async function library(pdfs: readonly Pdf[]) {
  AssetService.resetInstance();
  const vault = createInMemoryApp();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Monsters');
  await assets.createCollection('Beasts');
  const provider = reader();
  bookProvider.set(provider);
  const paths = pdfs.map(pdfOf);
  for (const [index, pdfPath] of paths.entries()) {
    if (pdfPath && !pdfPath.startsWith(PATHS.missing)) await vault.app.vault.create(pdfPath, 'PDF');
    await takeBook(vault.app, provider, { id: `b${index}`, name: `Book ${index}`, collectionId: 'Monsters', coverPath: null, pdfPath, workedAt: null }, () => true);
  }
  return { ...vault, assets, paths: paths.filter((path): path is string => path !== null) };
}

/** Presses a button of the confirmation dialog Atlas shows over everything. */
async function press(label: string): Promise<void> {
  const button = await waitFor(() => screen.getByRole('button', { name: label }));
  act(() => button.click());
}

/** Deletes `collections`, confirmed, and gives the paragraphs the confirmation showed. */
async function deleteConfirmed(app: App, assets: AssetService, collections: readonly string[]): Promise<string[]> {
  const { result } = renderHook(() => useTagsAndCollections(app, assets, 'Monsters', { tokens: [], maps: [], books: [] }, vi.fn(), async () => undefined, async () => undefined));
  let deleted: Promise<boolean> = Promise.resolve(false);
  act(() => { deleted = result.current.handleDeleteCollections(collections.map((id) => ({ id, name: id }))); });
  await waitFor(() => screen.getByRole('button', { name: 'Delete' }));
  const shown = [...document.querySelectorAll('.atlas-text-dialog__message')].map((paragraph) => paragraph.textContent ?? '');
  await press('Delete');
  expect(await act(() => deleted)).toBe(true);
  return shown;
}

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

it.each(CASES)('says of %s what the delete does to the vault', async (_, pdfs, collections, text) => {
  const { app, assets, files, paths } = await library(pdfs);
  expect(await deleteConfirmed(app, assets, collections)).toEqual([collections.length === 1 ? ONE : TWO, text]);
  const deleted = collections.map((id) => `atlas-vtt/collections/${id}/`);
  const inVault = paths.filter((path) => !path.startsWith(PATHS.missing));
  expect(inVault.filter((path) => files.has(path))).toEqual(inVault.filter((path) => !deleted.some((folder) => path.startsWith(folder))));
  // What goes, goes to the trash in its collection's folder: no PDF is trashed or deleted on its own.
  const trashed = vi.mocked(app.fileManager.trashFile).mock.calls.map(([item]) => item.path);
  expect(trashed).toEqual(expect.arrayContaining(collections.map((id) => `atlas-vtt/collections/${id}`)));
  const removed = vi.mocked(app.vault.adapter.remove).mock.calls.map(([path]) => path);
  expect([...trashed, ...removed].filter((path) => path.endsWith('.pdf'))).toEqual([]);
});

it('counts, takes out and forgets only the books of the registered provider; another\'s stay, to be placed as any book whose collection went', async () => {
  const { app, assets } = await library(['outside']);
  const other = { ...reader(), id: 'scanner' } as BookProvider;
  await takeBook(app, other, { id: 's1', name: 'Scanned', collectionId: 'Monsters', coverPath: null, pdfPath: null, workedAt: null }, () => true);
  await renameBookTo(app, 's1', 'My Scan');
  await setTagsOfBooks(app, [{ id: 's1', tags: ['Bestiary'] }]);
  const registered = bookProvider.get()!;

  expect(await deleteConfirmed(app, assets, ['Monsters'])).toEqual([ONE, '1 book is forgotten, with what was read from it. Its PDF stays in the vault.']);
  expect(BookStore.forApp(app).get('b0')).toBeUndefined();
  expect(vi.mocked(registered.forget).mock.calls).toEqual([['b0']]);
  expect(other.forget).not.toHaveBeenCalled();
  expect(BookStore.forApp(app).get('s1')).toMatchObject({ provider: 'scanner', customName: 'My Scan', tags: ['Bestiary'] });

  await followCollections(app);
  expect(BookStore.forApp(app).get('s1')?.collection).toBe(assets.getDefaultCollectionId());
});
