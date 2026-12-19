import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, FileText } from 'lucide-react';
import type { App } from 'obsidian';
import type { BookProvider } from '../../../api/apiTypes';
import { BookStore } from '../../../books/BookStore';
import { bookName, type BookAsset } from '../../../books/bookTypes';
import { t } from '../../../i18n';
import { useBookProvider } from '../../../packages/components/asset-manager/hooks/useBookCards';
import { coverUrl } from '../../../packages/components/asset-manager/utils/bookCards';
import { SegmentedControl, type SegmentedOption } from '../../../packages/components/primitives/SegmentedControl';
import LinkedNotePicker from '../LinkedNotePicker';
import { ItemPicker, type PickerItem } from '../ItemPicker';

/** Whether the DM screen's linked path names a book: a PDF, the library's book whose PDF lies there. */
export const isBookPath = (path: string | null): boolean => path !== null && path.toLowerCase().endsWith('.pdf');

const NO_BOOKS: readonly BookAsset[] = [];
const followNothing = (): (() => void) => () => undefined;
const noBooks = (): readonly BookAsset[] => NO_BOOKS;

/** The registered provider's books, while it shows books in a host of Atlas's (`BookProvider.show`); read once `active`. */
export function useShownBooks(app: App, active: boolean): { provider: BookProvider | null; books: readonly BookAsset[] } {
  const registered = useBookProvider();
  const provider = registered?.show ? registered : null;
  const store = provider ? BookStore.forApp(app) : null;
  const all = useSyncExternalStore(store?.subscribe ?? followNothing, store?.getSnapshot ?? noBooks);
  useEffect(() => {
    if (store && active) store.load().catch((error: unknown) => console.error('[Atlas] Reading the books failed:', error));
  }, [store, active]);
  const books = provider ? all.filter((book) => book.provider === provider.id) : NO_BOOKS;
  return { provider, books };
}

const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 50;

/** Books offered for linking: those whose PDF is in the vault, name matches above path matches, newest first within each. */
export function rankBooks(app: App, books: readonly BookAsset[], query: string): BookAsset[] {
  const needle = query.trim().toLowerCase();
  const nameMatches = (book: BookAsset): boolean => bookName(book).toLowerCase().includes(needle);
  return books
    .filter((book) => book.pdfPath !== null && app.vault.getFileByPath(book.pdfPath) !== null)
    .filter((book) => !needle || nameMatches(book) || (book.pdfPath ?? '').toLowerCase().includes(needle))
    .sort((a, b) => (needle ? Number(nameMatches(b)) - Number(nameMatches(a)) : 0) || b.modifiedAt - a.modifiedAt)
    .slice(0, needle ? SEARCH_LIMIT : RECENT_LIMIT);
}

function bookRow(app: App, book: BookAsset): PickerItem {
  const path = book.pdfPath ?? '';
  const cover = coverUrl(app, book);
  return {
    key: path,
    name: bookName(book),
    detail: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : t('csm.loot.vaultRoot'),
    time: book.modifiedAt,
    art: cover ? <img className="atlas-linked-note-item-cover" src={cover} alt="" draggable={false} /> : <BookOpen />,
  };
}

type Kind = 'notes' | 'books';

const KINDS: readonly SegmentedOption<Kind>[] = [
  { value: 'notes', label: t('dashboard.notes'), icon: <FileText /> },
  { value: 'books', label: t('dashboard.books'), icon: <BookOpen /> },
];

/** The pane's picker: notes, and the library's books beside them where there are books to show here. */
export function NoteOrBookPicker({ app, books, onSelect }: { app: App; books: readonly BookAsset[]; onSelect: (path: string) => void }): React.JSX.Element {
  const [kind, setKind] = useState<Kind>('notes');
  const rank = useCallback((query: string): PickerItem[] => rankBooks(app, books, query).map((book) => bookRow(app, book)), [app, books]);
  const offered = rankBooks(app, books, '').length > 0;
  if (!offered) return <LinkedNotePicker app={app} onSelect={onSelect} />;
  return (
    <div className="atlas-dm-link-picker">
      <SegmentedControl className="atlas-dm-link-kind" value={kind} options={KINDS} onChange={setKind} ariaLabel={t('dashboard.linkKind')} roving />
      {kind === 'notes' ? <LinkedNotePicker app={app} onSelect={onSelect} /> : <ItemPicker noun="books" rank={rank} onSelect={onSelect} />}
    </div>
  );
}

/**
 * The box the provider shows the book in: filled while it is mounted, for this book and this provider, and emptied
 * through what `show` returned as it leaves, the book or the provider changes, or the screen closes.
 */
export function BookHost({ provider, bookId }: { provider: BookProvider; bookId: string }): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !provider.show) return undefined;
    return provider.show(bookId, host);
  }, [provider, bookId]);
  return <div ref={hostRef} className="atlas-dm-book-host" />;
}
