import React, { useEffect, useMemo, type RefObject } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../i18n';
import { fold, searchOutline, type Searchable } from '../../read/sideSearch';
import type { OutlineEntry } from '../../source/pdfTypes';
import { layoutHeight, observeScrollerRect } from '../common/observeScrollerRect';
import { MatchedText } from './MatchedText';
import type { PagePlace } from './ReaderContext';

/** Estimated height of one table-of-contents row and fallback viewport size for jsdom tests. */
const OUTLINE_ROW_HEIGHT = 36;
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
export function searchableOutline(entries: readonly OutlineEntry[], depth = 0, prefix = '', out: Searchable<OutlineItem>[] = []): Searchable<OutlineItem>[] {
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!entry) continue;
    const key = `${prefix}${index}:${entry.title}`;
    out.push({ item: { entry, key }, depth, folded: [fold(entry.title || t('reader.contents.untitled')), entry.page === null ? '' : String(entry.page + 1)] });
    if (entry.children.length > 0) searchableOutline(entry.children, depth + 1, `${key}/`, out);
  }
  return out;
}

interface ContentsRowProps {
  readonly entry: OutlineEntry;
  readonly depth: number;
  /** It matches the search; else it is above a match in the outline, and shown quieter. */
  readonly match: boolean;
  readonly words: readonly string[];
  readonly index: number;
  readonly top: number;
  readonly measureRef: (element: HTMLLIElement | null) => void;
  readonly go: (place: PagePlace) => void;
}

const ContentsRow = React.memo(function ContentsRow({ entry, depth, match, words, index, top, measureRef, go }: ContentsRowProps): React.JSX.Element {
  const marked = match ? words : NO_WORDS;
  return (
    <li
      ref={measureRef}
      data-index={index}
      className="asi-reader-side__tree-item"
      data-above={match ? undefined : ''}
      style={{ transform: `translateY(${top}px)`, ...(depth > 0 ? { [INDENT]: `${depth * OUTLINE_INDENT_PX}px` } : undefined) }}
    >
      <button type="button" className="asi-reader-side__row" data-match={match && words.length > 0 ? '' : undefined} disabled={entry.page === null} onClick={() => entry.page !== null && go({ page: entry.page, top: entry.top })}>
        <span className="asi-reader-side__text"><MatchedText text={entry.title || t('reader.contents.untitled')} words={marked} /></span>
        {entry.page !== null && <span className="asi-reader-side__page"><MatchedText text={String(entry.page + 1)} words={marked} /></span>}
      </button>
    </li>
  );
});

/**
 * The outline, virtualized so books with thousands of entries mount only the rows in view; an entry turns to its page
 * and height. Searched (`words`), it shows the entries that match, each under the entries above it in the outline.
 */
export function SideContents({ entries, words, scroller, go }: { entries: readonly OutlineEntry[]; words: readonly string[]; scroller: RefObject<HTMLDivElement | null>; go: (place: PagePlace) => void }): React.JSX.Element {
  const searchable = useMemo(() => searchableOutline(entries), [entries]);
  const shown = useMemo(() => searchOutline(searchable, words), [searchable, words]);
  const rows = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => OUTLINE_ROW_HEIGHT,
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
  if (shown.length === 0) return <p className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  return (
    <ul className="asi-reader-side__tree asi-reader-side__tree--virtual" style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map((row) => {
        const found = shown[row.index];
        if (!found) return null;
        return (
          <ContentsRow
            key={row.key}
            entry={found.item.entry}
            depth={found.depth}
            match={found.match}
            words={words}
            index={row.index}
            top={row.start}
            measureRef={rows.measureElement}
            go={go}
          />
        );
      })}
    </ul>
  );
}
