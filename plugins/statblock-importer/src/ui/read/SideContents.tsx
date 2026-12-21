import { usePageNumbers } from './PageNumbersContext';
import React, { useCallback, useEffect, useMemo, type RefObject } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../i18n';
import { indexEntries } from '../../read/outlineIndexes';
import { foldedOutline, searchedRows, shownFor } from '../../read/outlineFolds';
import { currentEntry } from '../../read/outlinePlace';
import { fold, searchOutline, type Searchable } from '../../read/sideSearch';
import type { OutlineEntry } from '../../source/pdfTypes';
import { layoutHeight, observeScrollerRect } from '../common/observeScrollerRect';
import { usePageCount } from '../panel/PanelContext';
import { ContentsRow, type OutlineItem } from './ContentsRow';
import { usePages } from './PagesContext';
import { shownPages } from './pageView';
import { useReader, type PagePlace } from './ReaderContext';
import { useContentsFolds } from './useContentsFolds';
import { useCurrentInView } from './useCurrentInView';

/** Estimated height of one table-of-contents row and fallback viewport size for jsdom tests. */
const OUTLINE_ROW_HEIGHT = 36;
/** Between two rows, as between the rows of the other side lists (`$side-row-gap` in `_reader.scss`). */
const OUTLINE_ROW_GAP = 4;
const INITIAL_OUTLINE_RECT = { width: 248, height: 600 };
const observeOutlineScroller = observeScrollerRect(INITIAL_OUTLINE_RECT);
const estimateOutlineSize = (): number => OUTLINE_ROW_HEIGHT;
const measureOutlineRow = (element: Element): number => layoutHeight(element, OUTLINE_ROW_HEIGHT);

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

/**
 * The outline, virtualized so books with thousands of entries mount only the rows in view; an entry turns to its page
 * and height. Its entries open and close (`useContentsFolds`); the ones it keeps open by hand are kept under `scope`,
 * the list it shows. Searched (`words`), it shows the entries that match wherever they stand, each under the entries
 * above it in the outline. The entry the reader is at (`currentEntry`) is marked, also among what a search shows, and
 * brought into view as the pages turn; folded away, the entry above it that is shown is marked instead.
 */
export const SideContents = React.memo(function SideContents({ entries, words, scroller, go, scope = '' }: { entries: readonly OutlineEntry[]; words: readonly string[]; scroller: RefObject<HTMLDivElement | null>; go: (place: PagePlace) => void; scope?: string }): React.JSX.Element {
  const numbers = usePageNumbers();
  const searchable = useMemo(() => searchableOutline(entries, 0, '', [], numbers.label), [entries, numbers]);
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
  const { parents, chain, isOpen, setOpen } = useContentsFolds(searchable, current, scope);
  const searched = words.length > 0;
  const shown = useMemo(() => (searched ? searchedRows(searchOutline(searchable, words), parents) : foldedOutline(searchable, parents, isOpen)), [searched, searchable, words, parents, isOpen]);
  const currentRow = useMemo(() => shownFor(shown, current, searched ? [] : chain), [shown, current, searched, chain]);
  const currentKey = shown[currentRow]?.item.key ?? null;
  const press = reader.contents?.press;
  const onPress = useCallback(({ key, entry }: OutlineItem): void => {
    if (entry.page === null) return;
    press?.(key, entry.page);
    go({ page: entry.page, top: entry.top });
  }, [press, go]);
  const rows = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scroller.current,
    estimateSize: estimateOutlineSize,
    gap: OUTLINE_ROW_GAP,
    overscan: 6,
    initialRect: INITIAL_OUTLINE_RECT,
    observeElementRect: observeOutlineScroller,
    measureElement: measureOutlineRow,
    getItemKey: (index) => shown[index]?.item.key ?? index,
  });
  // What a search finds is read from its top.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [scroller, words]);
  useCurrentInView(scroller, rows, currentKey, pagesKey, searched);
  if (shown.length === 0) return <p className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  return (
    <ul className="asi-reader-side__tree asi-reader-side__tree--virtual" data-folds={parents.size > 0 ? '' : undefined} style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map((row) => {
        const found = shown[row.index];
        if (!found) return null;
        return (
          <ContentsRow
            key={row.key}
            item={found.item}
            depth={found.depth}
            current={row.index === currentRow}
            match={found.match}
            words={words}
            open={found.parent && !searched ? found.open : null}
            index={row.index}
            top={row.start}
            measureRef={rows.measureElement}
            onPress={onPress}
            onFold={setOpen}
          />
        );
      })}
    </ul>
  );
});
