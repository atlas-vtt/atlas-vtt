import type * as React from 'react';
import type { App } from 'obsidian';
import type { BookRect } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { getDomHost } from '../../../../host/dom';
import { forgetBooks, moveBooksTo } from '../../../../books/libraryBooks';
import { showAtlasToast } from '../../../../react/components/AtlasToast';
import { confirmAction, type ConfirmDialogOptions } from '../../../../ui/confirmDialog';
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

/** The confirmation of forgetting books: their notes and tokens stay, and nothing goes to the trash. */
export function forgetConfirmation(books: readonly AnyAsset[]): ConfirmDialogOptions {
  return {
    title: books.length === 1 ? t('am.book.forgetTitleOne') : t('am.book.forgetTitleMany', { count: books.length }),
    message: [t('am.book.forgetKeeps', { count: books.length })],
    list: books.length === 1 ? undefined : books.map((book) => book.name),
    icon: 'book-x',
    confirmLabel: t('am.book.forget', { count: books.length }),
    destructive: true,
  };
}

/** Forgets books once the GM confirmed it: they leave the library, and their provider forgets them. */
export async function forgetBookCards(app: App, books: readonly AnyAsset[], setSelectedAssetIds: React.Dispatch<React.SetStateAction<string[]>>): Promise<void> {
  const focus = planLeavingFocus(books.map((book) => book.id));
  if (!(await confirmAction(forgetConfirmation(books)))) {
    focus.restore();
    return;
  }
  const leaving = new Set(books.map((book) => book.id));
  await forgetBooks(app, [...leaving]);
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
