import { usePageNumbers } from './PageNumbersContext';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown } from 'lucide-react';
import { useStore } from 'zustand';
import { t } from '../../i18n';
import { bookmarkEntries, bookmarkInView } from '../../read/bookmarks';
import type { StatblockName } from '../../read/bookSearch';
import { fold, matchesAll } from '../../read/sideSearch';
import { Button, LabelTooltip } from '../common/primitives';
import { useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { keyCapOf } from './bookKeys';
import { BookmarkRow } from './BookmarkRow';
import { usePages } from './PagesContext';
import { shownPages } from './pageView';

const NO_WORDS: readonly string[] = [];

/**
 * A bookmark whose name is to be typed now, as its maker asks the list for it. The list that takes the request says so
 * (`taken`), and its maker forgets it then: a list drawn again later starts no typing of its own.
 */
export interface NamingBookmark {
  readonly page: number;
  readonly taken: () => void;
}

/**
 * The bookmarks in page order, each with its page and its name (the user's, else its first statblock's), turning to its
 * page (`onGo` after) and with its own ways to be renamed and taken off: a list, whether it stands in Read's side panel
 * or shows under a bar's button, never a menu. `naming` opens a bookmark's name to be typed. A search's `words` keep
 * those they are found in by name or page.
 */
export function BookmarkList({ statblocks, onGo, className, id, naming = null, words = NO_WORDS }: { statblocks: readonly StatblockName[]; onGo?: () => void; className?: string; id?: string; naming?: NamingBookmark | null; words?: readonly string[] }): React.JSX.Element {
  const job = useBookSession();
  const { dispatch } = usePages();
  const bookmarks = useStore(job.reader.store, (record) => record.bookmarks);
  const names = useStore(job.reader.store, (record) => record.bookmarkNames);
  const pageCount = usePageCount();
  const [asked, setAsked] = useState<NamingBookmark | null>(null);
  const [typing, setTyping] = useState<number | null>(null);
  if (naming !== asked) {
    setAsked(naming);
    if (naming) setTyping(naming.page);
  }
  useEffect(() => {
    naming?.taken();
  }, [naming]);
  const numbers = usePageNumbers();
  const searchable = useMemo(() => bookmarkEntries(bookmarks, names, statblocks).map((entry) => ({ entry, folded: [fold(entry.name ?? ''), fold(t('book.find.page', { page: numbers.label(entry.page) }))] })), [bookmarks, names, statblocks, numbers]);
  const entries = searchable.filter((each) => matchesAll(each.folded, words)).map((each) => each.entry);
  if (searchable.length > 0 && entries.length === 0) return <p id={id} className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  return (
    <div id={id} className={className ?? 'asi-book-marks__list'}>
      {entries.length === 0 && <p className="asi-book-marks__empty">{t('book.bookmarks.empty')}</p>}
      {entries.length > 0 && (
        <ul className="asi-book-marks__rows" aria-label={t('book.bookmarks.label')}>
          {entries.map((entry) => (
            <BookmarkRow
              key={entry.page}
              entry={entry}
              words={words}
              naming={typing === entry.page}
              onGo={() => {
                dispatch({ type: 'goto', page: entry.page, pageCount });
                onGo?.();
              }}
              onName={() => setTyping(entry.page)}
              onNamed={(name) => {
                if (name !== null) job.reader.edit({ type: 'nameBookmark', page: entry.page, name });
                setTyping(null);
              }}
              onRemove={() => job.reader.edit({ type: 'toggleBookmark', page: entry.page })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Marks the page in view (the page alone, or the first page of the spread), or takes the mark off the page in view that
 * has one, as B does; `onMarked` hears of a page newly marked.
 */
export function BookmarkToggle({ onMarked }: { onMarked?: (page: number) => void }): React.JSX.Element {
  const job = useBookSession();
  const { keys } = usePanel();
  const { viewer } = usePages();
  const pages = shownPages(viewer, usePageCount());
  const { page, marked } = bookmarkInView(useStore(job.reader.store, (record) => record.bookmarks), pages.length > 0 ? pages : [viewer.page]);
  const toggle = t(marked ? 'book.bookmarks.unmarkKey' : 'book.bookmarks.markKey', { key: keyCapOf('bookmark') });
  const press = (): void => {
    job.reader.edit({ type: 'toggleBookmark', page });
    if (!marked) onMarked?.(page);
  };
  const latest = useRef(press);
  useEffect(() => {
    latest.current = press;
  });
  useEffect(() => keys.useAction('bookmark', () => {
    latest.current();
    return true;
  }), [keys]);
  return (
    <LabelTooltip label={toggle}>
      <Button type="button" variant="ghost" size="icon" className="asi-book-marks__toggle" aria-label={toggle} aria-pressed={marked} onClick={press}>
        <Bookmark aria-hidden />
      </Button>
    </LabelTooltip>
  );
}

/** The book's bookmarks in a bar: the toggle, and the list under the next button, which a page newly marked opens to be named. A press elsewhere or Escape closes the list. */
export function BookmarkButtons({ statblocks }: { statblocks: readonly StatblockName[] }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<NamingBookmark | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const away = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    doc.addEventListener('pointerdown', away);
    return () => doc.removeEventListener('pointerdown', away);
  }, [open]);

  return (
    <div
      ref={root}
      className="asi-book-marks"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        event.stopPropagation();
      }}
    >
      <BookmarkToggle onMarked={(page) => {
        setNaming({ page, taken: () => setNaming(null) });
        setOpen(true);
      }} />
      <LabelTooltip label={t('book.bookmarks.label')}>
        <Button type="button" variant="ghost" size="icon" className="asi-book-marks__open" aria-label={t('book.bookmarks.label')} aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden />
        </Button>
      </LabelTooltip>
      {open && <BookmarkList id={listId} statblocks={statblocks} naming={naming} onGo={() => setOpen(false)} />}
    </div>
  );
}
