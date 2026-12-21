import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../../i18n';
import { layoutHeight, observeScrollerRect } from '../../common/observeScrollerRect';
import { hitOfRow, rowIndexOfKey, rowOfHit, type FindList, type FindRow } from './findList';
import { FindRowView } from './FindRows';
import { SCROLL_AREA } from '../../kit/scrollArea';

/** A row's height before it is measured: Atlas's control height, and a head's with the room over it. */
const ROW_HEIGHT = 30;
const SECTION_HEIGHT = 30;
const GROUP_HEIGHT = 32;
/** A note hit's two lines: the words found and, under them, the highlight. */
const NOTE_HEIGHT = 46;
const INITIAL_RECT = { width: 480, height: 480 };
const observeScroller = observeScrollerRect(INITIAL_RECT);
/** The mean width of a character of the list's text, and the share of a line that may stand before its match. */
const CHAR_PX = 6.6;
const LEAD_SHARE = 0.34;
const LINE_INSET = 44;

/** Characters of a line that may stand before its match in a list `width` pixels wide whose lines stand in by `inset`. */
export function leadFor(width: number, inset = LINE_INSET): number {
  return Math.max(8, Math.floor(((width - inset) / CHAR_PX) * LEAD_SHARE));
}

function estimate(row: FindRow | undefined): number {
  if (row?.kind === 'hit' && row.hit.kind === 'note') return NOTE_HEIGHT;
  return row?.kind === 'section' ? SECTION_HEIGHT : row?.kind === 'page' ? GROUP_HEIGHT : ROW_HEIGHT;
}

/** The first of the heads that stand right over `row`, so a result's heads come into view with it. */
function headOver(rows: readonly FindRow[], row: number): number {
  let at = row;
  while (at > 0 && rows[at - 1]?.kind !== 'hit') at--;
  return at;
}

/** The first of `places`, which lie one under the other, that ends below `top`; `-1` for none. */
function firstBelow(places: readonly { readonly end: number }[], top: number): number {
  let [low, high] = [0, places.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((places[middle]?.end ?? Infinity) > top) high = middle;
    else low = middle + 1;
  }
  return low < places.length ? low : -1;
}

export interface FindResultsProps {
  readonly id: string;
  readonly list: FindList;
  /** The current result, by its place among the results. */
  readonly current: number;
  /** Changes with the query: a new one shows its list from the top. */
  readonly query: string;
  /** The pointer moved onto a result: it is the current one now. */
  readonly onActive: (at: number) => void;
  readonly onPick: (at: number) => void;
}

/**
 * The search's results as one list, of which only the rows in view are mounted, so a word with thousands of lines
 * scrolls as a short one does. There is one current result: the keys move it and keep it in view, and the pointer
 * makes the result it moves onto the current one. A pointer that rests moves nothing, also while the list scrolls
 * under it. Rows that arrive over the
 * ones looked at, as a book still being read gives more pages, push nothing away: the row under the pointer, or the
 * first in view once the list was scrolled, stays where it is.
 */
export function FindResults({ id, list, current, query, onActive, onPick }: FindResultsProps): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const { rows } = list;
  const [lead, setLead] = useState(18);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: useCallback((index: number) => estimate(rows[index]), [rows]),
    overscan: 8,
    initialRect: INITIAL_RECT,
    observeElementRect: observeScroller,
    measureElement: (element) => layoutHeight(element, ROW_HEIGHT),
    getItemKey: useCallback((index: number) => rows[index]?.key ?? index, [rows]),
  });

  useLayoutEffect(() => {
    const element = scroller.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view || !('ResizeObserver' in view)) return undefined;
    const resized = new view.ResizeObserver(() => {
      if (element.clientWidth > 0) setLead(leadFor(element.clientWidth));
    });
    resized.observe(element);
    return () => resized.disconnect();
  }, []);

  // What is held in place as rows arrive: its key and how far below the list's top edge it stands.
  const held = useRef<{ readonly key: string; readonly below: number } | null>(null);
  const pointed = useRef<string | null>(null);
  // Read from every row's place, not from the rows mounted: right after the list was moved to hold a row, those
  // are still the rows of where it stood before.
  const remember = useCallback((): void => {
    const element = scroller.current;
    if (!element) return;
    const top = element.scrollTop;
    const places = virtual.measurementsCache;
    const index = pointed.current !== null ? rowIndexOfKey(rows, pointed.current) : top > 0 ? firstBelow(places, top) : -1;
    const [place, key] = [places[index], rows[index]?.key];
    held.current = place && key !== undefined ? { key, below: place.start - top } : null;
  }, [rows, virtual]);

  const shownQuery = useRef(query);
  const shownRows = useRef(rows);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (shownQuery.current !== query) {
      shownQuery.current = query;
      held.current = null;
      element.scrollTop = 0;
    } else if (shownRows.current !== rows && held.current) {
      const { key, below } = held.current;
      const index = rowIndexOfKey(rows, key);
      const start = index >= 0 ? virtual.measurementsCache[index]?.start : undefined;
      if (start !== undefined && Math.abs(start - below - element.scrollTop) >= 1) element.scrollTop = start - below;
    }
    shownRows.current = rows;
    remember();
  });

  // The result the pointer made current last, until the list has seen it.
  const byPointer = useRef(-1);
  // The list comes back on the current result; a step up brings the heads over a result into view with it.
  const before = useRef<number | null>(null);
  useLayoutEffect(() => {
    const row = rowOfHit(list, current);
    const last = before.current;
    before.current = current;
    // What the pointer made current is under the pointer: the list stays as it is.
    const pointedAt = byPointer.current === current;
    byPointer.current = -1;
    if (row === undefined || last === current || pointedAt) return;
    if (last === null) {
      if (current > 0) virtual.scrollToIndex(row, { align: 'center' });
    } else virtual.scrollToIndex(current < last ? headOver(rows, row) : row, { align: 'auto' });
  }, [current, list, rows, virtual]);

  // Where the pointer was last seen, anywhere in the window, and whether its last move came from another place. A
  // list that opens or scrolls under a pointer at rest is sent a move too, from the same place: only a move from one
  // place to another is the pointer's own.
  const seen = useRef<{ readonly x: number; readonly y: number; readonly moved: boolean } | null>(null);
  useEffect(() => {
    const doc = scroller.current?.ownerDocument;
    if (!doc) return undefined;
    const follow = (event: PointerEvent): void => {
      const last = seen.current;
      const moved = last !== null && (Math.abs(last.x - event.clientX) >= 1 || Math.abs(last.y - event.clientY) >= 1);
      seen.current = moved || last === null ? { x: event.clientX, y: event.clientY, moved } : { x: last.x, y: last.y, moved: false };
    };
    doc.addEventListener('pointermove', follow, true);
    return () => doc.removeEventListener('pointermove', follow, true);
  }, []);
  const point = (event: React.PointerEvent): void => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-key]');
    const nextKey = row?.dataset.key ?? null;
    if (pointed.current !== nextKey) {
      pointed.current = nextKey;
      remember();
    }
    if (seen.current?.moved !== true) return;
    const at = Number(row?.dataset.at ?? -1);
    if (at < 0 || at === current) return;
    byPointer.current = at;
    onActive(at);
  };
  return (
    <div
      ref={scroller}
      id={id}
      role="listbox"
      aria-label={t('book.find.results')}
      className={`asi-book-find__list ${SCROLL_AREA}`}
      onScroll={remember}
      onPointerMove={point}
      onPointerLeave={() => {
        pointed.current = null;
        remember();
      }}
    >
      <div className="asi-book-find__rows" style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map((item) => {
          const row = rows[item.index];
          if (!row) return null;
          const at = hitOfRow(list, item.index);
          return (
            <FindRowView
              key={item.key}
              row={row}
              listId={id}
              index={item.index}
              top={item.start}
              at={at}
              current={at === current}
              total={list.hits.length}
              lead={lead}
              measure={virtual.measureElement}
              onPick={onPick}
            />
          );
        })}
      </div>
    </div>
  );
}
