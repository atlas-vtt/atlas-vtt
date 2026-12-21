// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { moveBooks, moveBooksToFolder, placeBooks, relocateBookFolder, upsertBook } from '../../../src/app/books/bookEdits';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { readBooksText, serializeBooks } from '../../../src/app/books/booksFile';
import { BookStore } from '../../../src/app/books/BookStore';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { moveBooksToFolderIn, takeBook } from '../../../src/app/books/libraryBooks';
import { bookMenuEntries } from '../../../src/app/packages/components/asset-manager/contextMenus/bookMenuEntries';
import { renameAssetFolder } from '../../../src/app/packages/components/asset-manager/utils/assetFolderRename';
import { folderIdOf, readTabFolders, relativeFolderPath, tabFolderPath } from '../../../src/app/packages/components/asset-manager/utils/assetFolders';
import { createSubfolder, folderContents, moveFoldersIntoFolder, trashFolderIfEmpty } from '../../../src/app/packages/components/asset-manager/utils/assetFolderTree';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import { tabHasFolders } from '../../../src/app/packages/components/asset-manager/utils/tabKinds';
import { ensureFolder } from '../../../src/app/plugin/vaultFolders';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const book = (id: string, overrides: Partial<BookAsset> = {}): BookAsset => ({
  id,
  type: 'book',
  name: `Book ${id}`,
  customName: null,
  collection: 'Demo',
  collectionUid: 'uid-demo',
  tags: [],
  createdAt: 100,
  modifiedAt: 100,
  coverPath: null,
  pdfPath: `PDFs/${id}.pdf`,
  aspect: null,
  provider: 'atlas-books',
  ...overrides,
});

function provider(): BookProvider {
  return {
    id: 'atlas-books',
    open: vi.fn(),
    add: vi.fn(),
    drop: vi.fn(),
    status: () => null,
    subscribe: () => () => undefined,
    forget: vi.fn(async () => undefined),
    collectionChanged: vi.fn(),
  } as never;
}

beforeEach(() => { bookProvider.clear(); });
afterEach(() => {
  AssetService.resetInstance();
  bookProvider.clear();
  vi.restoreAllMocks();
});

describe('book folder persistence and pure edits', () => {
  it('serializes, reads, and sanitizes optional book folder paths', () => {
    const valid = readBooksText(serializeBooks([book('a', { folder: 'Core/Rules' }), book('b')]));
    expect(valid.kind).toBe('books');
    if (valid.kind !== 'books') return;
    expect(valid.books[0]?.folder).toBe('Core/Rules');
    expect('folder' in (valid.books[1] ?? {})).toBe(false);

    const dirty = readBooksText(JSON.stringify({
      format: 1,
      books: [
        book('slash', { folder: ' /Core\\Rules/ ' }),
        book('escape', { folder: '../Outside' }),
        book('empty', { folder: '   ' }),
      ],
    }));
    expect(dirty.kind).toBe('books');
    if (dirty.kind !== 'books') return;
    expect(dirty.books.find((b) => b.id === 'slash')?.folder).toBe('Core/Rules');
    expect(dirty.books.find((b) => b.id === 'escape')?.folder).toBeUndefined();
    expect(dirty.books.find((b) => b.id === 'empty')?.folder).toBeUndefined();
  });

  it('moves, relocates, preserves on upsert/collection rename, and clears on collection change', () => {
    const books = new Map<string, BookAsset>([
      ['a', book('a')],
      ['b', book('b', { folder: 'Core/Sub' })],
      ['c', book('c', { collection: 'Other', collectionUid: 'uid-other', folder: 'Core' })],
    ]);

    expect(moveBooksToFolder(books, ['a'], 'Core', 200)).toHaveLength(1);
    expect(books.get('a')?.folder).toBe('Core');
    expect(moveBooksToFolder(books, ['a'], 'Core', 201)).toHaveLength(0);

    // Rename folder Core -> Rules relocates both direct and nested books in Demo only
    const relocated = relocateBookFolder(books, 'Demo', 'Core', 'Rules', 300);
    expect(relocated.map((entry) => entry.id).sort()).toEqual(['a', 'b']);
    expect(books.get('a')?.folder).toBe('Rules');
    expect(books.get('b')?.folder).toBe('Rules/Sub');
    expect(books.get('c')?.folder).toBe('Core');

    // Provider upsert keeps folder in same collection
    upsertBook(books, { id: 'a', name: 'Renamed By Provider', collectionId: 'Demo', coverPath: null, pdfPath: null, workedAt: 400 }, 'atlas-books', {
      collections: [{ id: 'Demo', uid: 'uid-demo' }, { id: 'Other', uid: 'uid-other' }],
      defaultId: 'Demo',
    }, 400);
    expect(books.get('a')?.folder).toBe('Rules');

    // Renaming the collection preserves the book's folder; deleting it clears the folder
    placeBooks(books, { collections: [{ id: 'Demo Renamed', uid: 'uid-demo' }], defaultId: 'Demo Renamed' }, 500);
    expect(books.get('a')?.collection).toBe('Demo Renamed');
    expect(books.get('a')?.folder).toBe('Rules');
    expect(books.get('c')?.collection).toBe('Demo Renamed');
    expect(books.get('c')?.folder).toBeUndefined();

    // Moving to another collection clears the old folder
    moveBooks(books, ['a'], { id: 'Fresh', uid: 'uid-fresh' }, 600);
    expect(books.get('a')?.collection).toBe('Fresh');
    expect(books.get('a')?.folder).toBeUndefined();
  });
});

describe('Books tab vault folders', () => {
  it('supports creating, renaming, nesting, listing contents, and deleting book folders without touching PDFs', async () => {
    const { app, files } = createInMemoryApp({ files: { 'PDFs/core.pdf': 'pdf-bytes', 'PDFs/adv.pdf': 'pdf-bytes' } });
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    const collection = assets.getDefaultCollectionId();
    const reg = provider();
    bookProvider.set(reg);

    expect(tabHasFolders('books')).toBe(true);
    await takeBook(app, reg, { id: 'core', name: 'Core Rules', collectionId: collection, coverPath: null, pdfPath: 'PDFs/core.pdf', workedAt: null }, () => true);
    await takeBook(app, reg, { id: 'adv', name: 'Adventure', collectionId: collection, coverPath: null, pdfPath: 'PDFs/adv.pdf', workedAt: null }, () => true);

    const base = tabFolderPath(collection, 'books');
    await ensureFolder(app, `${base}/Core`);
    const coreId = folderIdOf(`${base}/Core`);
    const subId = await createSubfolder(app, coreId, 'Tier 1');
    await ensureFolder(app, `${base}/Archive`);
    const archiveId = folderIdOf(`${base}/Archive`);

    expect(readTabFolders(app, collection, 'books').map((f) => f.path).sort()).toEqual(['Archive', 'Core', 'Core/Tier 1']);

    // Move books into Core and Core/Tier 1
    await moveBooksToFolderIn(app, ['core'], relativeFolderPath(base, coreId));
    await moveBooksToFolderIn(app, ['adv'], relativeFolderPath(base, subId));
    const store = BookStore.forApp(app);
    expect(bookCard(app, store.get('core')!, null).folderId).toBe(coreId);
    expect(bookCard(app, store.get('adv')!, null).folderId).toBe(subId);

    // Rename Core -> Rules updates both vault folder and stored book folders
    const rulesId = await renameAssetFolder(app, assets, coreId, 'Rules');
    expect(rulesId).toBe(folderIdOf(`${base}/Rules`));
    expect(store.get('core')?.folder).toBe('Rules');
    expect(store.get('adv')?.folder).toBe('Rules/Tier 1');

    // Move Rules into Archive updates both vault folder and nested books
    const movedFolders = await moveFoldersIntoFolder(app, assets, [rulesId!], base, archiveId);
    expect(movedFolders.moved).toEqual([{ from: rulesId, to: folderIdOf(`${base}/Archive/Rules`) }]);
    expect(store.get('core')?.folder).toBe('Archive/Rules');
    expect(store.get('adv')?.folder).toBe('Archive/Rules/Tier 1');

    // folderContents reports direct books and subfolders so Delete/Move contents moves everything out
    const archiveRulesId = folderIdOf(`${base}/Archive/Rules`);
    const inside = await folderContents(app, assets, archiveRulesId, base, archiveId);
    expect(inside.assetIds).toEqual(['core']);
    expect(inside.folderIds).toEqual([folderIdOf(`${base}/Archive/Rules/Tier 1`)]);

    await moveBooksToFolderIn(app, inside.assetIds, relativeFolderPath(base, archiveId));
    await moveFoldersIntoFolder(app, assets, inside.folderIds, base, archiveId);
    expect(await trashFolderIfEmpty(app, assets, archiveRulesId)).toBe(true);
    expect(store.get('core')?.folder).toBe('Archive');
    expect(store.get('adv')?.folder).toBe('Archive/Tier 1');

    // Original PDFs in the vault were never moved or deleted
    expect(files.has('PDFs/core.pdf')).toBe(true);
    expect(files.has('PDFs/adv.pdf')).toBe(true);
  });

  it('offers Move to folder in the book context menu when folders are enabled', () => {
    const { app } = createInMemoryApp();
    const setIsMoveModalOpen = vi.fn();
    const card = bookCard(app, book('a'), null);
    const entries = bookMenuEntries(card, [card], {
      app,
      canMoveToFolder: true,
      transferTargets: [],
      setIsMoveModalOpen,
      pickCollection: vi.fn(),
      setInputModalState: vi.fn(),
      setSelectedAssetIds: vi.fn(),
      selectedAssetIds: ['a'],
      assets: [card],
      availableTags: [],
      setTagsOfAssets: vi.fn(),
      handleCreateTag: vi.fn(),
      onClose: vi.fn(),
    } as never);
    const moveEntry = entries.find((entry) => 'label' in entry && entry.label === 'Move to folder…');
    expect(moveEntry).toBeDefined();
    if (moveEntry && 'onClick' in moveEntry) moveEntry.onClick?.();
    expect(setIsMoveModalOpen).toHaveBeenCalledWith(true);
  });
});
