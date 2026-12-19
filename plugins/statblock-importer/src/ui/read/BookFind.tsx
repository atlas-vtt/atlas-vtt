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
import { FindList } from './FindList';
import { usePages } from './PagesContext';
import { useOptionalReader } from './ReaderContext';
import { useBookSearch } from './useBookSearch';

const NO_NAMES: readonly StatblockName[] = [];
/** Today's unvirtualized dropdown caps DOM rows while the search engine and result model stay uncapped. */
const MAX_DISPLAY_HITS = 200;

/** The active hit marked on its page (`rects` pins the exact line/heading in page points). */
export interface FindMarkHit {
  readonly page: number;
  readonly index: number;
  readonly line?: number;
  readonly rects?: readonly Rect[];
}

/** What Read marks on its pages: every match of the query, the one gone to set apart. */
export interface FindMark {
  readonly query: string;
  readonly hit: FindMarkHit | null;
}

interface BookFindProps {
  /** The book's statblocks, found by name; none before it was read for them, `null` where none are ever read: then pages and text are searched. */
  readonly statblocks: readonly StatblockName[] | null;
  /** Read: told what to mark; Enter goes on to the next hit (Shift+Enter back) and the field stays open. */
  readonly onMark?: (mark: FindMark | null) => void;
}

function markHitOf(hit: BookSearchHit | undefined): FindMarkHit | null {
  if (!hit) return null;
  if (hit.kind === 'text') return { page: hit.page, index: hit.index, line: hit.line, rects: hit.place.rects };
  if (hit.kind === 'heading') return { page: hit.page, index: 0, ...(hit.place.line !== null ? { line: hit.place.line } : {}), rects: hit.place.rects };
  return null;
}

/**
 * The book's search in its bar: a button that opens a field, as Ctrl/Cmd+F does, with what it finds
 * listed under it. Arrow keys and Enter pick a hit, which turns to its page and puts the list away, so
 * the page can be seen; the field stays open (Read's with its marks), so the Escape that follows closes
 * the search and not the book's panel, and the list comes back as the query changes, an arrow key is
 * pressed or the field is clicked. Escape or a press elsewhere closes the field, which keeps its query
 * for the next time.
 */
export function BookFind({ statblocks, onMark }: BookFindProps): React.JSX.Element {
  const { keys } = usePanel();
  const { dispatch } = usePages();
  const reader = useOptionalReader();
  const pageCount = usePageCount();
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState(true);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // The hit gone to last in Read, by its place in the list: Enter goes on from it.
  const [picked, setPicked] = useState<number | null>(null);
  // An Enter before anything is found, while the pages' text is searched: it goes to the first hit as it comes.
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const result = useBookSearch(open ? query : '', statblocks ?? NO_NAMES);
  const hits = useMemo(() => (result.flat.length > MAX_DISPLAY_HITS ? result.flat.slice(0, MAX_DISPLAY_HITS) : result.flat), [result.flat]);
  const placeholder = t(statblocks === null ? 'tokens.findPlaceholder' : 'book.find.placeholder');
  const goneTo = useMemo(() => (picked === null ? null : markHitOf(hits[picked])), [picked, hits]);
  const busy = result.status === 'searching' || result.status === 'indexing';

  const focusField = useCallback((): void => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const show = useCallback((): void => {
    setOpen(true);
    setListed(true);
  }, []);
  useEffect(() => keys.useFind(() => {
    show();
    focusField();
  }), [keys, show, focusField]);
  useEffect(() => {
    if (open) focusField();
  }, [open, focusField]);
  // Open, the search is what Escape closes first wherever the focus went in the book; the book keeps its keys.
  useEffect(() => (open ? keys.useEscape(() => {
    setOpen(false);
    return true;
  }) : undefined), [keys, open]);
  useEffect(() => {
    const valid = open && parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS;
    onMark?.(valid ? { query, hit: goneTo } : null);
  }, [onMark, open, query, goneTo]);

  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const away = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    doc.addEventListener('pointerdown', away);
    return () => doc.removeEventListener('pointerdown', away);
  }, [open]);

  const pick = (hit: BookSearchHit, index: number): void => {
    const place = placeOfHit(hit);
    if (reader && !place.statblockId) {
      reader.go({
        page: place.page,
        top: place.top,
        ...(place.rects.length > 0 ? { focus: { type: 'flash', page: place.page, rects: place.rects } } : {}),
      });
    } else {
      dispatch({ type: 'goto', page: place.page, pageCount, ...(place.statblockId ? { show: place.statblockId } : {}) });
    }
    setListed(false);
    setPicked(index);
    setActive(index);
  };

  useEffect(() => {
    if (awaiting === null) return;
    const first = hits[0];
    if (awaiting !== query || (!first && !busy)) setAwaiting(null);
    else if (first) {
      setAwaiting(null);
      pick(first, 0);
    }
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const around = (by: number): number => (active + by + hits.length) % hits.length;
    if (step !== 0 && hits.length > 0) {
      if (listed) setActive(around(step));
      setListed(true);
    } else if (event.key === 'Enter' && hits.length === 0 && busy) {
      setAwaiting(query);
    } else if (event.key === 'Enter' && hits.length > 0) {
      // In Read the first Enter goes to the hit chosen, each one after it to the next.
      const index = onMark && picked !== null ? around(event.shiftKey ? -1 : 1) : active;
      const hit = hits[index];
      if (hit) pick(hit, index);
    } else if (event.key === 'Escape') setOpen(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const label = t('book.find.label', { key: Platform.isMacOS ? '⌘F' : 'Ctrl+F' });
  const shown = listed && query.trim() !== '';
  if (!open) {
    return (
      <div ref={root} className="asi-book-find">
        <LabelTooltip label={label}>
          <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={show}><Search aria-hidden /></Button>
        </LabelTooltip>
      </div>
    );
  }
  return (
    <div ref={root} className="asi-book-find" data-open>
      <div className="asi-book-find__field">
        <Search aria-hidden />
        <input
          ref={field}
          type="text"
          role="combobox"
          aria-expanded={shown}
          aria-controls={listId}
          aria-activedescendant={shown && hits.length > 0 ? `${listId}-${active}` : undefined}
          aria-label={placeholder}
          placeholder={placeholder}
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setPicked(null);
            setListed(true);
          }}
          onClick={() => setListed(true)}
          onKeyDown={onKeyDown}
        />
      </div>
      {shown && (
        <FindList
          id={listId}
          hits={hits}
          totalCount={result.flat.length}
          status={result.status}
          index={result.index}
          active={active}
          onActive={setActive}
          onPick={(hit) => pick(hit, hits.indexOf(hit))}
        />
      )}
    </div>
  );
}
