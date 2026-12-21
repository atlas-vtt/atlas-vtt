import type * as React from 'react';
import type { App } from 'obsidian';
import type { BookRect } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { getDomHost } from '../../../../host/dom';
import { deleteBooks, moveBooksTo, vaultPdfsOf, type BookPdf } from '../../../../books/libraryBooks';
import { showAtlasToast } from '../../../../react/components/AtlasToast';
import { confirmWithOption, type ConfirmDialogOptions, type DialogOption } from '../../../../ui/confirmDialog';
import { t } from '../../../../i18n';
import type { AnyAsset, CollectionOption } from '../types';
import { cardIn } from './cardFocus';
import { planLeavingFocus } from './leavingFocus';
import { MOVED_TOAST_MS, movedWhat } from './moveNotice';
import { MOVE_PROBLEM_TOAST_MS } from './optimisticMove';
import type { CollectionTransferContext } from './collectionTransferActions';

/** Whether every asset named is a book: a selection holds the cards of one tab. */
export const areBooks = (assets: readonly AnyAsset[]): boolean => assets.length > 0 && assets.every((asset) => asset.type === 'books');

/** Where the cover of the book's mounted card stands on screen; none where no card of it is mounted or laid out. */
export function coverRectOf(bookId: string): BookRect | undefined {
  const cover = cardIn(getDomHost().activeDocument(), bookId)?.querySelector('.atlas-asset-card-thumb');
  const box = cover?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? { x: box.left, y: box.top, width: box.width, height: box.height } : undefined;
}

/**
 * Opens a book in its provider; the asset manager, which lies over the whole window, closes first. The provider hears
 * where the book's cover stood, read before the asset manager starts to fade.
 */
export function openBook(onClose: () => void, bookId: string): void {
  const provider = bookProvider.get();
  if (!provider) return;
  const from = coverRectOf(bookId);
  onClose();
  provider.open(bookId, from);
}

/**
 * The option to trash the books' PDFs in the vault with them: ticked where each lies in its collection's folder, where
 * the provider copied it, and unticked where one is the user's own file elsewhere, which its label then counts.
 */
function trashOption(books: readonly AnyAsset[], pdfs: readonly BookPdf[]): DialogOption | undefined {
  if (pdfs.length === 0) return undefined;
  const elsewhere = pdfs.filter((pdf) => !pdf.inCollection).length;
  const label = books.length > 1 && elsewhere > 0 && elsewhere < pdfs.length
    ? t('am.book.trashPdfsWithOwn', { count: elsewhere })
    : t('am.book.trashPdfs', { count: books.length });
  return { label, checked: elsewhere === 0 };
}

/** The confirmation of deleting books: what goes with them, what stays, and whether their PDFs go to the trash too. */
export function bookDeleteConfirmation(books: readonly AnyAsset[], pdfs: readonly BookPdf[]): ConfirmDialogOptions {
  const [first] = books;
  const single = books.length === 1 && first !== undefined;
  return {
    title: single ? t('am.delete.titleOne', { name: first.name }) : t('am.book.deleteTitleMany', { count: books.length }),
    message: [t('am.book.deleteKeeps', { count: books.length })],
    list: single ? undefined : books.map((book) => book.name),
    icon: 'book-x',
    option: trashOption(books, pdfs),
    confirmLabel: t('common.delete'),
    destructive: true,
  };
}

/** Deletes books once the GM confirmed it: they leave the library, their provider deletes what it kept, and their PDFs go where asked. */
export async function deleteBookCards(app: App, books: readonly AnyAsset[], setSelectedAssetIds: React.Dispatch<React.SetStateAction<string[]>>): Promise<void> {
  const focus = planLeavingFocus(books.map((book) => book.id));
  const ids = books.map((book) => book.id);
  const trashPdfs = await confirmWithOption(bookDeleteConfirmation(books, vaultPdfsOf(app, ids)));
  if (trashPdfs === null) {
    focus.restore();
    return;
  }
  const leaving = new Set(ids);
  await deleteBooks(app, ids, trashPdfs);
  setSelectedAssetIds((previous) => previous.filter((id) => !leaving.has(id)));
  focus.afterLeaving();
}

/** Moves books to `target` (Move to collection…) and says so, with the way to the collection they went to. */
export async function moveBookCards(context: CollectionTransferContext, books: readonly AnyAsset[], target: CollectionOption): Promise<void> {
  const what = movedWhat(books);
  const ids = books.map((book) => book.id);
  const focus = planLeavingFocus(ids);
  try {
    await moveBooksTo(context.app, ids, target.id);
    context.setSelectedAssetIds((previous) => previous.filter((id) => !ids.includes(id)));
    focus.afterLeaving();
    const message = t('transfer.moved', { what, target: target.name });
    const { openCollection } = context;
    if (openCollection) showAtlasToast(message, MOVED_TOAST_MS, { label: t('transfer.openCollection'), run: () => openCollection(target.id, ids) });
    else showAtlasToast(message);
  } catch (error) {
    console.error(`[Atlas] Could not move books to ${target.id}:`, error);
    showAtlasToast(t('transfer.moveFailed', { what, error: error instanceof Error ? error.message : String(error) }), MOVE_PROBLEM_TOAST_MS);
  }
}
