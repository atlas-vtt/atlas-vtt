import { MENU_SEPARATOR, type ContextMenuEntry } from '../../../../react/components/context-menu/AtlasContextMenu';
import { bookProvider } from '../../../../books/bookProvider';
import { BookStore } from '../../../../books/BookStore';
import { renameBookTo } from '../../../../books/libraryBooks';
import { formatHotkey } from '../../../../keyboard/mapHotkeys';
import { runInBackground } from '../../../../utils/backgroundTask';
import { t } from '../../../../i18n';
import { COLLECTION_ICON } from '../components/collectionGlyph';
import type { AnyAsset } from '../types';
import { deleteBookCards, openBook } from '../utils/bookActions';
import type { AssetContextMenuDeps } from './assetContextMenu';
import { tagsEntry } from './assetOrganiseEntries';

/** Open, and what the provider adds for one book: each of its rows leads out of the asset manager, which closes first. */
function playEntries(book: AnyAsset, selected: readonly AnyAsset[], deps: AssetContextMenuDeps): ContextMenuEntry[] {
  const provider = bookProvider.get();
  if (!provider || selected.length > 1) return [];
  return [
    { type: 'item', label: t('am.menu.openBook'), icon: 'book-open', detail: formatHotkey('Enter'), onClick: () => openBook(deps.onClose, book.id) },
    ...(provider.menu?.(book.id) ?? []).map((item): ContextMenuEntry => ({
      type: 'item',
      label: item.title,
      icon: item.icon,
      onClick: () => {
        deps.onClose();
        item.run();
      },
    })),
  ];
}

/**
 * Rename… for one book: the user's own name for it, which its provider's updates leave alone. The field's placeholder
 * is the provider's name, which an empty field gives the book again.
 */
function renameEntries(book: AnyAsset, selected: readonly AnyAsset[], deps: AssetContextMenuDeps): ContextMenuEntry[] {
  if (selected.length > 1) return [];
  const askToRename = (): void => deps.setInputModalState({
    isOpen: true,
    title: t('am.menu.renameTitle', { name: book.name }),
    placeholder: BookStore.forApp(deps.app).get(book.id)?.name ?? t('am.menu.newName'),
    defaultValue: book.name,
    allowEmpty: true,
    onConfirm: (name) => runInBackground(renameBookTo(deps.app, book.id, name), `Renaming book ${book.id}`),
  });
  return [{ type: 'item', label: t('am.menu.renameBook'), icon: 'edit', onClick: askToRename }];
}

/**
 * A book card's menu, in the groups every card's menu has: bring it into play (Open and the provider's rows), file it
 * (Rename, Move to collection, Tags; a book has one record, so it is moved, never copied) and delete it.
 */
export function bookMenuEntries(book: AnyAsset, selected: AnyAsset[], deps: AssetContextMenuDeps): ContextMenuEntry[] {
  const filing: ContextMenuEntry[] = [
    ...renameEntries(book, selected, deps),
    ...(deps.canMoveToFolder
      ? [{ type: 'item' as const, label: t('am.menu.moveToFolder'), icon: 'folder-input', onClick: () => deps.setIsMoveModalOpen(true) }]
      : []),
    ...(deps.transferTargets.length > 0
      ? [{ type: 'item' as const, label: t('am.menu.moveToCollection'), icon: COLLECTION_ICON, onClick: () => deps.pickCollection(selected, 'move') }]
      : []),
    tagsEntry(book, deps),
  ];
  const remove: ContextMenuEntry = {
    type: 'item',
    label: t('am.book.delete', { count: selected.length }),
    icon: 'trash',
    detail: formatHotkey('Delete'),
    destructive: true,
    onClick: () => runInBackground(deleteBookCards(deps.app, selected, deps.setSelectedAssetIds), 'Deleting books'),
  };
  return [playEntries(book, selected, deps), filing, [remove]]
    .filter((group) => group.length > 0)
    .flatMap((group, index) => (index > 0 ? [MENU_SEPARATOR, ...group] : group));
}
