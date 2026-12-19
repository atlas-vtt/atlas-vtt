import { usePageNumbers } from './PageNumbersContext';
import React, { useCallback, useEffect, useMemo, type RefObject } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../i18n';
import { indexEntries } from '../../read/outlineIndexes';
import { currentEntry } from '../../read/outlinePlace';
import { fold, searchOutline, type Searchable } from '../../read/sideSearch';
import type { OutlineEntry } from '../../source/pdfTypes';
import { layoutHeight, observeScrollerRect } from '../common/observeScrollerRect';
import { usePageCount } from '../panel/PanelContext';
import { MatchedText } from './MatchedText';
import { usePages } from './PagesContext';
import { shownPages } from './pageView';
import { useReader, type PagePlace } from './ReaderContext';
import { useCurrentInView } from './useCurrentInView';

/** Estimated height of one table-of-contents row and fallback viewport size for jsdom tests. */
const OUTLINE_ROW_HEIGHT = 36;
/** Between two rows, as between the rows of the other side lists (`$side-row-gap` in `_reader.scss`). */
const OUTLINE_ROW_GAP = 4;
const OUTLINE_INDENT_PX = 12;
/** An entry's indent, taken by its row inside its padding: the row and its highlight span the list at every depth. */
const INDENT = '--asi-outline-indent';
const INITIAL_OUTLINE_RECT = { width: 248, height: 600 };
const observeOutlineScroller = observeScrollerRect(INITIAL_OUTLINE_RECT);
const NO_WORDS: readonly string[] = [];

interface OutlineItem {
  readonly entry: OutlineEntry;
  readonly key: string;
}

/** The outline in reading order, each entry with its depth and its texts folded for the search, once per outline. */
export function searchableOutline(entries: readonly OutlineEntry[], depth = 0, prefix = '', out: Searchable<OutlineItem>[] = [], label: (page: number) => string = (page) => String(page + 1)): Searchable<OutlineItem>[] {
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!entry) continue;
    const key = `${prefix}${index}:${entry.title}`;
    out.push({ item: { entry, key }, depth, folded: [fold(entry.title || t('reader.contents.untitled')), entry.page === null ? '' : label(entry.page)] });
    if (entry.children.length > 0) searchableOutline(entry.children, depth + 1, `${key}/`, out, label);
  }
  return out;
}

interface ContentsRowProps {
  readonly item: OutlineItem;
  readonly depth: number;
  /** The entry the reader is at. */
  readonly current: boolean;
  /** It matches the search; else it is above a match in the outline, and shown quieter. */
  readonly match: boolean;
  readonly words: readonly string[];
  readonly index: number;
  readonly top: number;
  readonly measureRef: (element: HTMLLIElement | null) => void;
  readonly onPress: (item: OutlineItem) => void;
}

const ContentsRow = React.memo(function ContentsRow({ item, depth, current, match, words, index, top, measureRef, onPress }: ContentsRowProps): React.JSX.Element {
  const numbers = usePageNumbers();
  const { entry } = item;
  const marked = match ? words : NO_WORDS;
  return (
    <li
      ref={measureRef}
      data-index={index}
      className="asi-reader-side__tree-item"
      data-above={match ? undefined : ''}
      style={{ transform: `translateY(${top}px)`, ...(depth > 0 ? { [INDENT]: `${depth * OUTLINE_INDENT_PX}px` } : undefined) }}
    >
      <button type="button" className="asi-reader-side__row" aria-current={current ? 'true' : undefined} data-match={match && words.length > 0 ? '' : undefined} disabled={entry.page === null} onClick={() => onPress(item)}>
        <span className="asi-reader-side__text"><MatchedText text={entry.title || t('reader.contents.untitled')} words={marked} /></span>
        {entry.page !== null && <span className="asi-reader-side__page"><MatchedText text={numbers.label(entry.page)} words={marked} /></span>}
      </button>
    </li>
  );
});

/**
 * The outline, virtualized so books with thousands of entries mount only the rows in view; an entry turns to its page
 * and height. Searched (`words`), it shows the entries that match, each under the entries above it in the outline.
 * The entry the reader is at (`currentEntry`) is marked, also among what a search shows, and brought into view as
 * the pages turn.
 */
export function SideContents({ entries, words, scroller, go }: { entries: readonly OutlineEntry[]; words: readonly string[]; scroller: RefObject<HTMLDivElement | null>; go: (place: PagePlace) => void }): React.JSX.Element {
  const numbers = usePageNumbers();
  const searchable = useMemo(() => searchableOutline(entries, 0, '', [], numbers.label), [entries, numbers]);
  const shown = useMemo(() => searchOutline(searchable, words), [searchable, words]);
  const { viewer } = usePages();
  const pageCount = usePageCount();
  const reader = useReader();
  const pagesKey = shownPages(viewer, pageCount).join(',');
  const pressed = reader.contents?.pressed ?? null;
  const places = useMemo(() => {
    const asides = indexEntries(entries);
    return searchable.map(({ item }) => ({ key: item.key, page: item.entry.page, aside: asides.has(item.entry) }));
  }, [entries, searchable]);
  const current = useMemo(() => currentEntry(places, pagesKey === '' ? [] : pagesKey.split(',').map(Number), pressed), [places, pagesKey, pressed]);
  const currentRow = useMemo(() => (current === null ? -1 : shown.findIndex((found) => found.item.key === current)), [shown, current]);
  const press = reader.contents?.press;
  const onPress = useCallback(({ key, entry }: OutlineItem): void => {
    if (entry.page === null) return;
    press?.(key, entry.page);
    go({ page: entry.page, top: entry.top });
  }, [press, go]);
  const rows = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => OUTLINE_ROW_HEIGHT,
    gap: OUTLINE_ROW_GAP,
    overscan: 6,
    initialRect: INITIAL_OUTLINE_RECT,
    observeElementRect: observeOutlineScroller,
    measureElement: (element) => layoutHeight(element, OUTLINE_ROW_HEIGHT),
    getItemKey: (index) => shown[index]?.item.key ?? index,
  });
  // What a search finds is read from its top.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [scroller, words]);
  useCurrentInView(scroller, rows, currentRow, pagesKey, words.length > 0);
  if (shown.length === 0) return <p className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  return (
    <ul className="asi-reader-side__tree asi-reader-side__tree--virtual" style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map((row) => {
        const found = shown[row.index];
        if (!found) return null;
        return (
          <ContentsRow
            key={row.key}
            item={found.item}
            depth={found.depth}
            current={found.item.key === current}
            match={found.match}
            words={words}
            index={row.index}
            top={row.start}
            measureRef={rows.measureElement}
            onPress={onPress}
          />
        );
      })}
    </ul>
  );
}
