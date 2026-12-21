import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from '../../i18n';
import type { PageNumbers } from '../../read/pageNumbers';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../read/searchQuery';
import type { Shelf } from '../../shelf/Shelf';
import type { Handover, ShelfHeld } from '../../shelf/shelfTypes';
import { FindNote, shelfNotes, type Note } from '../read/find/FindNote';
import { leadFor } from '../read/find/FindResults';
import { useShelfSearch, type ShelfSearch } from '../read/find/useShelfSearch';
import { libraryRows, rowHeight, rowStarts, rowTop, type LibraryRow } from './libraryRows';
import { LibraryRowView } from './LibraryRowView';
import { useScrolledRows } from './useScrolledRows';
import { useWholeBooks } from './useWholeBooks';

/** How far a result's line stands in from the list's edge: past the cover, to where the book's name begins, and the page. */
const LINE_INSET = 124;
const NO_BOOKS: ReadonlySet<string> = new Set();
const NO_WORDS: ReadonlySet<string> = new Set();

export interface LibraryFindProps {
  readonly shelf: Shelf;
  readonly query: string;
  /** The books searched: those of the collection shown. */
  readonly within: ReadonlySet<string>;
  /** A book's cover's address; `null` for none. */
  readonly cover: (sha256: string) => string | null;
  readonly numbers: (held: ShelfHeld) => PageNumbers | null;
  /** Opens the book with what its own search takes. */
  readonly onOpen: (sha256: string, handover: Handover) => void;
}

/** The quiet lines under the list: why nothing is listed yet, or nothing at all, and how many books are still being read. */
function notesOf(found: ShelfSearch, searched: boolean, books: number): Note[] {
  const note = (text: string): Note => ({ text, share: null });
  if (books === 0) return [note(t('book.find.noBooks'))];
  if (!searched) return [note(t('library.find.typeMore'))];
  const quiet = found.books.length === 0 && found.reading === 0;
  const lead = quiet && found.settled ? [note(t('library.find.nothing'))] : found.books.length === 0 && !found.settled ? [note(t('library.find.searching'))] : [];
  return [...lead, ...shelfNotes(found)];
}

/**
 * The search of the text of the library's books, under Atlas's books on its Books tab: one section, headed as Atlas
 * heads its own, which folds away, with each book that holds the search (its cover, its name, how much it holds) and
 * an index of it under it (`libraryRows`), and a button that lists all of its results. Books join it as they answer;
 * what answered the query before fades while the one just typed is looked up. Only the rows in view of Atlas's
 * scroller are mounted. The arrow keys walk the list once it has the focus, Enter opens the current row, as a press
 * does: a book on its own list of results, a result at its place with the search's marks.
 */
export function LibraryFind({ shelf, query, within, cover, numbers, onOpen }: LibraryFindProps): React.JSX.Element {
  const found = useShelfSearch(shelf, query, true, null, within);
  const held = useSyncExternalStore(shelf.subscribe, shelf.getSnapshot);
  const [asked, setAsked] = useState<{ readonly query: string; readonly books: ReadonlySet<string> }>({ query, books: NO_BOOKS });
  const askedNow = asked.query === query ? asked.books : NO_BOOKS;
  const whole = useWholeBooks(shelf, found.stale ? '' : query, askedNow);
  const rows = useMemo(() => libraryRows(found.books, whole, askedNow), [found.books, whole, askedNow]);
  const rowIndexByKey = useMemo(() => new Map(rows.map((row, index) => [row.key, index])), [rows]);
  const starts = useMemo(() => rowStarts(rows), [rows]);
  const [collapsed, setCollapsed] = useState(false);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const { rows: shown, scroller } = useScrolledRows(list, starts);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const current = currentKey === null ? -1 : (rowIndexByKey.get(currentKey) ?? -1);
  const [lead, setLead] = useState(18);
  const listId = useId();
  const searched = useMemo(() => parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS, [query]);
  const bookBySha = useMemo(() => new Map(found.books.map((book) => [book.sha256, book])), [found.books]);
  const total = useMemo(() => found.books.reduce((sum, book) => sum + book.count, 0), [found.books]);

  const heldBy = useMemo(() => new Map(held.books.map((each) => [each.book.sha256, each])), [held]);
  const numbersOf = useCallback((sha256: string): PageNumbers | undefined => {
    const each = heldBy.get(sha256);
    return (each && numbers(each)) ?? undefined;
  }, [heldBy, numbers]);
  const wordsOf = (sha256: string): ReadonlySet<string> => heldBy.get(sha256)?.index.vocabulary ?? NO_WORDS;

  useLayoutEffect(() => {
    const view = list?.ownerDocument.defaultView;
    if (!list || !view || !('ResizeObserver' in view)) return undefined;
    const resized = new view.ResizeObserver(() => {
      if (list.clientWidth > 0) setLead(leadFor(list.clientWidth, LINE_INSET));
    });
    resized.observe(list);
    return () => resized.disconnect();
  }, [list]);

  const latest = useRef({ rows, found, query, onOpen });
  useEffect(() => {
    latest.current = { rows, found, query, onOpen };
  });
  const pick = useCallback((index: number): void => {
    const { rows: listed, found: answer, query: typed, onOpen: open } = latest.current;
    const row = listed[index];
    if (!row) return;
    setCurrentKey(row.key);
    if (row.kind === 'more') {
      setAsked((before) => {
        const books = new Set(before.query === typed ? before.books : NO_BOOKS);
        if (row.more > 0) books.add(row.sha256);
        else books.delete(row.sha256);
        return { query: typed, books };
      });
      return;
    }
    const sha256 = row.kind === 'book' ? row.book.sha256 : row.sha256;
    const alike = answer.books.find((book) => book.sha256 === sha256)?.alike ?? [];
    open(sha256, { query: typed, hit: row.kind === 'book' ? null : row.hit, alike });
  }, []);
  const point = useCallback((index: number): void => {
    const key = latest.current.rows[index]?.key ?? null;
    setCurrentKey((before) => (before === key ? before : key));
  }, []);

  /** Brings row `index` into view in Atlas's scroller, the least way. */
  const reveal = (index: number): void => {
    const row = rows[index];
    const start = starts[index];
    if (!list || !scroller || !row || start === undefined) return;
    const top = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + start;
    const bottom = top + rowHeight(row);
    if (top < 0) scroller.scrollTop += top;
    else if (bottom > scroller.clientHeight) scroller.scrollTop += bottom - scroller.clientHeight;
  };
  const onKeyDown = (event: React.KeyboardEvent): void => {
    const last = rows.length - 1;
    const steps: Record<string, number> = { ArrowDown: current + 1, ArrowUp: current - 1, PageDown: current + 8, PageUp: current - 8, Home: 0, End: last };
    const to = steps[event.key];
    if (to !== undefined && last >= 0) {
      const at = Math.min(last, Math.max(0, current < 0 && event.key === 'ArrowUp' ? last : to));
      setCurrentKey(rows[at]?.key ?? null);
      reveal(at);
    } else if ((event.key === 'Enter' || event.key === ' ') && current >= 0) pick(current);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const totalOf = (row: LibraryRow): number => (row.kind === 'more' ? bookBySha.get(row.sha256)?.count ?? 0 : 0);
  const notes = notesOf(found, searched, within.size);
  const visible = rows.slice(shown.from, shown.to);
  return (
    <section className="asi-library-find" data-stale={found.stale || undefined} onContextMenu={(event) => event.stopPropagation()}>
      <div className="asi-library-find__head-row">
        <div
          className="asi-library-find__head"
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((before) => !before)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            setCollapsed((before) => !before);
          }}
        >
          <ChevronDown className="asi-library-find__chevron" data-collapsed={collapsed || undefined} aria-hidden="true" />
          <h3>{t('library.find.inText')}</h3>
          {total > 0 && <span className="asi-library-find__count">{total}</span>}
        </div>
      </div>
      {!collapsed && rows.length > 0 && (
        <div
          ref={setList}
          className="asi-library-find__list"
          role="listbox"
          tabIndex={0}
          aria-label={t('book.find.results')}
          aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
          style={{ height: starts.at(-1) }}
          onKeyDown={onKeyDown}
        >
          {visible.map((row, at) => {
            const index = shown.from + at;
            const sha256 = row.kind === 'book' ? row.book.sha256 : row.sha256;
            return (
              <LibraryRowView
                key={row.key}
                row={row}
                id={`${listId}-${index}`}
                index={index}
                top={rowTop(row, starts[index] ?? 0)}
                current={index === current}
                cover={row.kind === 'book' ? cover(sha256) : null}
                missing={row.kind === 'book' && (row.book.missing === true || heldBy.get(sha256)?.book.missing === true)}
                numbers={row.kind === 'section' || row.kind === 'page' || row.kind === 'note' ? numbersOf(sha256) : undefined}
                words={row.kind === 'page' ? wordsOf(sha256) : NO_WORDS}
                total={totalOf(row)}
                lead={lead}
                onPick={pick}
                onPoint={point}
              />
            );
          })}
        </div>
      )}
      {!collapsed && notes.map((note) => <FindNote key={note.text} note={note} />)}
    </section>
  );
}
