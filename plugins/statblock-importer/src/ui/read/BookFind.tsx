import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Platform } from 'obsidian';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { placeOfHit, type BookSearchHit } from '../../read/searchModel';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../read/searchQuery';
import { Button, LabelTooltip } from '../common/primitives';
import { usePageCount, usePanel } from '../panel/PanelContext';
import { FindField } from './find/FindField';
import { headPart, joinParts, textPart } from './find/findList';
import { FindNote, noteOf } from './find/FindNote';
import { FindResults } from './find/FindResults';
import { findKey, NO_CURSOR, placeOfCursor, type FindCursor } from './find/findWalk';
import { useFindRoom } from './find/useFindRoom';
import { useFoundMarks } from './find/useFoundMarks';
import { useHeldText } from './find/useHeldText';
import { usePages } from './PagesContext';
import { useOptionalReader } from './ReaderContext';
import { useBookSearch } from './useBookSearch';

const NO_NAMES: readonly StatblockName[] = [];

/**
 * The result gone to, to set apart among the matches marked on its page: the match its line's boxes hold (`rects`),
 * else the first at or under `top` (page points), as a contents entry leads to its title, else the match `index`.
 */
export interface FindMarkHit {
  readonly page: number;
  readonly index: number;
  readonly line?: number;
  readonly rects?: readonly Rect[];
  readonly top?: number;
}

/**
 * What Read marks on its pages for a while after a result was gone to: every match of the query, the one gone to set
 * apart. `since` is when it was gone to (`performance.now()`): the marks fade by it, on every page alike.
 */
export interface FindMark {
  readonly query: string;
  readonly hit: FindMarkHit | null;
  readonly since: number;
}

interface BookFindProps {
  /** The book's statblocks, found by name; none before it was read for them, `null` where none are ever read: then pages and text are searched. */
  readonly statblocks: readonly StatblockName[] | null;
  /** Read: told what to mark on the pages, from a result gone to until its marks have faded. */
  readonly onMark?: (mark: FindMark | null) => void;
}

function markHitOf(hit: BookSearchHit | undefined): FindMarkHit | null {
  if (!hit) return null;
  if (hit.kind === 'text') return { page: hit.page, index: hit.index, line: hit.line, rects: hit.place.rects };
  if (hit.kind === 'heading') return { page: hit.page, index: 0, ...(hit.place.line !== null ? { line: hit.place.line } : {}), rects: hit.place.rects };
  if (hit.kind === 'contents') return { page: hit.page, index: 0, ...(hit.place.top !== null ? { top: hit.place.top } : {}) };
  return null;
}

/**
 * The book's search in its bar: a button that opens a field, as Ctrl/Cmd+F does, with what it finds listed under it:
 * the page a number names, titles, then the text's lines by page. The arrow keys walk the list and Enter goes to the
 * current result, which turns to its page and puts the list away, so the page can be seen; Enter again goes to the
 * next, Shift+Enter to the one before, as the field's own steps do, and the field says where one is. The page gone to
 * shows the query's matches for a moment, then they fade. The search stands while the pages are turned by hand: a
 * press elsewhere only puts the list away.
 * It comes back as the query changes, an arrow key is pressed or the field is clicked. Escape or the field's close
 * button closes the search, which keeps its query for the next time; so does a press elsewhere while nothing is searched.
 */
export function BookFind({ statblocks, onMark }: BookFindProps): React.JSX.Element {
  const { keys } = usePanel();
  const { dispatch } = usePages();
  const reader = useOptionalReader();
  const pageCount = usePageCount();
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState(true);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<FindCursor>(NO_CURSOR);
  // An Enter before the query's results are there: it goes to the first as it comes.
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { result, stale } = useHeldText(useBookSearch(open ? query : '', statblocks ?? NO_NAMES));
  const { page, statblocks: named, contents, headings, textPages, textCount } = result;
  const head = useMemo(() => headPart({ page, statblocks: named, contents, headings }), [page, named, contents, headings]);
  const text = useMemo(() => textPart(textPages, textCount), [textPages, textCount]);
  const list = useMemo(() => joinParts(head, text), [head, text]);
  const at = useMemo(() => placeOfCursor(list, cursor), [list, cursor]);
  // The pages' text is searched from two characters on; a page's number may be one.
  const searched = open && parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS;
  const standing = searched || (open && list.hits.length > 0);
  const placeholder = t(statblocks === null ? 'tokens.findPlaceholder' : 'book.find.placeholder');
  const busy = result.status === 'searching' || result.status === 'indexing';
  const found = useFoundMarks(onMark);
  useFindRoom(root, open);

  const focusField = useCallback((): void => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const show = useCallback((): void => {
    setOpen(true);
    setListed(true);
  }, []);
  // Closed, the search keeps its query and forgets where it stood: opened again, it starts at the first result.
  const { light, clear } = found;
  const close = useCallback((): void => {
    setOpen(false);
    setCursor(NO_CURSOR);
    clear();
  }, [clear]);
  useEffect(() => keys.useFind(() => {
    show();
    focusField();
  }), [keys, show, focusField]);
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

  const go = (index: number): void => {
    const hit = list.hits[index];
    if (!hit) return;
    const place = placeOfHit(hit);
    if (reader && !place.statblockId) {
      reader.go({ page: place.page, top: place.top });
    } else {
      dispatch({ type: 'goto', page: place.page, pageCount, ...(place.statblockId ? { show: place.statblockId } : {}) });
    }
    if (searched) light(query, markHitOf(hit));
    setListed(false);
    setCursor({ key: findKey(list, index), went: true, walked: false });
  };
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
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : event.key === 'PageDown' ? 8 : event.key === 'PageUp' ? -8 : 0;
    if (move !== 0 && count > 0) walk(Math.abs(move) === 1 ? around(move) : Math.min(count - 1, Math.max(0, at + move)));
    // Home and End are the caret's until the list is walked.
    else if ((event.key === 'Home' || event.key === 'End') && cursor.walked && listed && count > 0) walk(event.key === 'Home' ? 0 : count - 1);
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
          <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={show}><Search aria-hidden /></Button>
        </LabelTooltip>
      </div>
    );
  }
  const note = searched ? noteOf(result, list.hits.length) : null;
  const shown = listed && (list.rows.length > 0 || note !== null);
  return (
    <div ref={root} className="asi-book-find" data-open>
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
      />
      {shown && (
        <div className="asi-book-find__results" data-stale={stale || undefined}>
          {list.rows.length > 0 && <FindResults id={listId} list={list} current={at} query={query} onActive={(index) => setCursor({ key: findKey(list, index), went: false, walked: cursor.walked })} onPick={pick} />}
          {note && <FindNote note={note} />}
        </div>
      )}
    </div>
  );
}
