import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Platform } from 'obsidian';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import type { NoteHit } from '../../read/noteHits';
import { placeOfHit, type HeadingHit, type SearchPlace, type TextLineHit } from '../../read/searchModel';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../read/searchQuery';
import { Button, LabelTooltip } from '../common/primitives';
import { useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { usePageNumbers } from './PageNumbersContext';
import { shownPages } from './pageView';
import { FindField } from './find/FindField';
import { hitKey, noteKey, rowOfHit } from './find/findList';
import { FindNote, noteOf, shelfNotes } from './find/FindNote';
import { markHitOf, type FindMark } from './find/foundMark';
import { pagesLong } from './find/pageNames';
import { withinPages, type PageScope } from './find/pageScope';
import { FindResults } from './find/FindResults';
import { findKey, NO_CURSOR, placeOfCursor, type FindCursor } from './find/findWalk';
import { useBookNotes } from './find/useBookNotes';
import { useFindLists } from './find/useFindLists';
import { useCrowdedFind } from './find/useCrowdedFind';
import { useFindRoom } from './find/useFindRoom';
import { useFoundMarks } from './find/useFoundMarks';
import { useHandover } from './find/useHandover';
import { useHeldText } from './find/useHeldText';
import { usePages } from './PagesContext';
import { useOptionalReader } from './ReaderContext';
import { useBookSearch } from './useBookSearch';

const NO_NAMES: readonly StatblockName[] = [];

export type { FindMark, FindMarkHit } from './find/foundMark';

interface BookFindProps {
  /** The book's statblocks, found by name; none before it was read for them, `null` where none are ever read: then pages and text are searched. */
  readonly statblocks: readonly StatblockName[] | null;
  /** Read: told what to mark on the pages, from a result gone to until its marks have faded. */
  readonly onMark?: (mark: FindMark | null) => void;
}

/**
 * The book's search in its bar: a button that opens a field, as Ctrl/Cmd+F does, with what it finds listed under it:
 * the page a number names, titles, the user's notes on the book's highlights, then the text's lines by page. The arrow
 * keys walk the list and Enter goes to the current result, which turns to its page and puts the list away, so the page
 * can be seen; Enter again goes to the next, Shift+Enter to the one before, as the field's own steps do, and the field
 * says where one is. The pages show the query's matches as the typing pauses, wherever they are; a result gone to sets
 * its own apart for a moment, then they fade; a note found turns to its highlight with the note open. The search
 * stands while the pages are turned by hand: a press elsewhere only puts the list away. Its field switches between
 * this book and all the library's books: then the other books that hold the search stand under this book's results,
 * each with its notes and its best few, and a press on one opens that book with the search and the result handed to
 * it, while this book stays open.
 * It comes back as the query changes, an arrow key is pressed or the field is clicked. Escape or the field's close
 * button closes the search, which keeps its query for the next time; so does a press elsewhere while nothing is searched.
 * F opens it held to the pages in view, which its field names without opening a results list: the pages keep their
 * live marks, Enter and Shift+Enter step through their text matches, and widening to the whole book or all books
 * opens the list.
 */
export function BookFind({ statblocks, onMark }: BookFindProps): React.JSX.Element {
  const { keys } = usePanel();
  const session = useBookSession();
  const { shelf, sha256 } = session;
  const { viewer, dispatch } = usePages();
  const reader = useOptionalReader();
  const pageCount = usePageCount();
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState(true);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<FindCursor>(NO_CURSOR);
  // An Enter before the query's results are there: it goes to the first as it comes.
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [held, setHeld] = useState<PageScope>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const searchedBook = useHeldText(useBookSearch(open ? query : '', statblocks ?? NO_NAMES));
  const { stale } = searchedBook;
  const result = useMemo(() => withinPages(searchedBook.result, held), [searchedBook.result, held]);
  // Notes open in the highlight's popover, which only Read has; a page-held search has no list and walks only text matches.
  const notes = useBookNotes(reader && held === null ? session.reader.store : null, open ? query : '');
  const { list, all, others } = useFindLists(result, notes, shelf, sha256, query, open, held !== null);
  const numbers = usePageNumbers();
  const at = useMemo(() => placeOfCursor(list, cursor), [list, cursor]);
  // The pages' text is searched from two characters on; a page's number may be one.
  const searched = open && parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS;
  const standing = searched || (open && list.hits.length > 0);
  const placeholder = t(statblocks === null ? 'tokens.findPlaceholder' : 'book.find.placeholder');
  const busy = result.status === 'searching' || result.status === 'indexing';
  const found = useFoundMarks(onMark, { query: searched ? query : '', alike: result.alike, alikeOf: result.query });
  useCrowdedFind(root, open);
  useFindRoom(root, open);

  const focusField = useCallback((): void => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const show = useCallback((pages: PageScope = null): void => {
    setOpen(true);
    setListed(true);
    setHeld(pages);
    setCursor(NO_CURSOR);
  }, []);
  // Closed, the search keeps its query and forgets where it stood: opened again, it starts at the first result.
  const { light, clear } = found;
  const close = useCallback((): void => {
    setOpen(false);
    setHeld(null);
    setCursor(NO_CURSOR);
    clear();
  }, [clear]);
  useEffect(() => keys.useFind(() => {
    show();
    focusField();
  }), [keys, show, focusField]);
  const { page, layout, firstPagePaired } = viewer;
  const inView = useMemo(() => shownPages({ page, layout, firstPagePaired }, pageCount), [page, layout, firstPagePaired, pageCount]);
  useEffect(() => keys.useAction('findPage', () => {
    show(inView.length > 0 ? inView : null);
    focusField();
    return true;
  }), [keys, show, focusField, inView]);
  useEffect(() => {
    if (open) focusField();
  }, [open, focusField]);
  // Open, the search is what Escape closes first wherever the focus went in the book; the book keeps its keys.
  useEffect(() => (open ? keys.useEscape(() => {
    close();
    return true;
  }) : undefined), [keys, open, close]);

  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const away = (event: PointerEvent): void => {
      if (root.current?.contains(event.target as Node)) return;
      if (standing) setListed(false);
      else close();
    };
    doc.addEventListener('pointerdown', away);
    return () => doc.removeEventListener('pointerdown', away);
  }, [open, standing, close]);

  const turnTo = (place: SearchPlace): void => {
    if (reader && !place.statblockId) reader.go({ page: place.page, top: place.top, ...(held ? { ifHidden: true } : {}) });
    else dispatch({ type: 'goto', page: place.page, pageCount, ...(place.statblockId ? { show: place.statblockId } : {}) });
  };
  const openNote = (hit: NoteHit): void => reader?.go({ page: hit.page, top: hit.top, focus: { type: 'open', id: hit.id, page: hit.page } });
  const go = (index: number): void => {
    const row = list.rows[rowOfHit(list, index) ?? -1];
    if (row?.kind !== 'hit') return;
    const { hit } = row;
    setListed(false);
    setCursor({ key: row.key, went: true, walked: false });
    // A result of another book, or the book itself: that book opens, and its own search takes what was found.
    const other = hit.kind === 'book' ? hit.sha256 : row.book;
    if (other !== undefined) {
      const alike = others.books.find((book) => book.sha256 === other)?.alike ?? [];
      shelf?.open(other, { query, hit: hit.kind === 'heading' || hit.kind === 'text' || hit.kind === 'note' ? hit : null, alike });
    } else if (hit.kind === 'note') openNote(hit);
    else if (hit.kind !== 'book') {
      turnTo(placeOfHit(hit));
      if (searched) light(query, markHitOf(hit), result.alike);
    }
  };
  useHandover(shelf, sha256, (handover) => {
    const found: HeadingHit | TextLineHit | NoteHit | null = handover.hit;
    setOpen(true);
    setHeld(null);
    setQuery(handover.query);
    setListed(found === null);
    setCursor(found ? { key: found.kind === 'note' ? noteKey(found) : `${found.near ? 'similar:' : ''}${hitKey(found)}`, went: true, walked: false } : NO_CURSOR);
    if (!found) return;
    if (found.kind === 'note') {
      openNote(found);
      return;
    }
    turnTo(found.place);
    light(handover.query, markHitOf(found), handover.alike);
  });
  const around = (by: number): number => (at + by + list.hits.length) % list.hits.length;
  /** To the current result, or on from it once it was gone to. A heading or line still that of the query before is waited for. */
  const step = (by: 1 | -1): void => {
    const kind = list.hits[at]?.kind;
    if (kind === undefined || (stale && (kind === 'text' || kind === 'heading'))) {
      if (busy || stale) setAwaiting(query);
      return;
    }
    go(cursor.went ? around(by) : at);
  };

  useEffect(() => {
    if (awaiting === null) return;
    if (awaiting !== query || (list.hits.length === 0 && !busy)) setAwaiting(null);
    else if (list.hits.length > 0 && !stale) {
      setAwaiting(null);
      go(0);
    }
  });

  // The rows keep one way to a result while the list they stand in changes under them.
  const latestGo = useRef(go);
  useEffect(() => {
    latestGo.current = go;
  });
  const pick = useCallback((index: number): void => latestGo.current(index), []);

  const walk = (index: number): void => {
    if (listed) setCursor({ key: findKey(list, index), went: false, walked: true });
    setListed(true);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const count = list.hits.length;
    const move = held === null ? (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : event.key === 'PageDown' ? 8 : event.key === 'PageUp' ? -8 : 0) : 0;
    if (move !== 0 && count > 0) walk(Math.abs(move) === 1 ? around(move) : Math.min(count - 1, Math.max(0, at + move)));
    // Home and End are the caret's until the list is walked.
    else if (held === null && (event.key === 'Home' || event.key === 'End') && cursor.walked && listed && count > 0) walk(event.key === 'Home' ? 0 : count - 1);
    else if (event.key === 'Enter') step(event.shiftKey ? -1 : 1);
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const label = t('book.find.label', { key: Platform.isMacOS ? '⌘F' : 'Ctrl+F' });
  if (!open) {
    return (
      <div ref={root} className="asi-book-find">
        <LabelTooltip label={label}>
          <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={() => show()}><Search aria-hidden /></Button>
        </LabelTooltip>
      </div>
    );
  }
  const note = searched ? noteOf(result, list.hits.length, all && !others.settled) : null;
  const foot = all ? shelfNotes(others) : [];
  const shown = held === null && listed && (list.rows.length > 0 || note !== null || (searched && foot.length > 0));
  return (
    <div ref={root} className="asi-book-find" data-open data-atlas-panel-hold="">
      <FindField
        input={field}
        query={query}
        placeholder={placeholder}
        listId={listId}
        expanded={shown && list.hits.length > 0}
        activeId={`${listId}-${at}`}
        count={list.hits.length > 0 ? { at, total: list.hits.length } : null}
        onQuery={(typed) => {
          setQuery(typed);
          setCursor(NO_CURSOR);
          setListed(true);
          clear();
        }}
        onKeyDown={onKeyDown}
        onShow={() => setListed(true)}
        onStep={step}
        onClose={close}
        {...(shelf ? { scope: { all, onToggle: () => {
          setHeld(null);
          setListed(true);
          if (held !== null) setCursor(NO_CURSOR);
          shelf.setAllBooks(held !== null || !all);
        } } } : {})}
        {...(held ? { held: { name: pagesLong(held, numbers), onWiden: () => {
          setHeld(null);
          setListed(true);
          setCursor(NO_CURSOR);
          focusField();
        } } } : {})}
      />
      {shown && (
        <div className="asi-book-find__results" data-stale={stale || others.stale || undefined}>
          {list.rows.length > 0 && <FindResults id={listId} list={list} current={at} query={query} onActive={(index) => setCursor({ key: findKey(list, index), went: false, walked: cursor.walked })} onPick={pick} />}
          {note && <FindNote note={note} />}
          {foot.map((each) => <FindNote key={each.text} note={each} />)}
        </div>
      )}
    </div>
  );
}
