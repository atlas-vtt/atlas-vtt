import React, { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Pencil } from 'lucide-react';
import { useStore } from 'zustand';
import { unionAll } from '../../geometry/rect';
import { t } from '../../i18n';
import { userRectOf } from '../../read/readerGeometry';
import type { StatblockName } from '../../read/bookSearch';
import { highlightSubpath } from '../../read/readerLinks';
import type { Highlight } from '../../read/readerTypes';
import type { OutlineEntry } from '../../source/pdfTypes';
import { layoutHeight, observeScrollerRect } from '../common/observeScrollerRect';
import { Button, LabelTooltip, SegmentedControl } from '../common/primitives';
import { BookmarkList, type NamingBookmark } from './BookmarkButtons';
import { useBookSession } from '../panel/PanelContext';
import { dragLink } from './bookLinks';
import { NameField, useFocusAfterNaming } from './NameField';
import { useReader, type PagePlace } from './ReaderContext';

type SideList = 'contents' | 'bookmarks' | 'highlights';

/** Estimated height of one table-of-contents row and fallback viewport size for jsdom tests. */
const OUTLINE_ROW_HEIGHT = 36;
const OUTLINE_INDENT_PX = 12;
const INITIAL_OUTLINE_RECT = { width: 248, height: 600 };
const observeOutlineScroller = observeScrollerRect(INITIAL_OUTLINE_RECT);

interface FlatOutlineEntry {
  readonly entry: OutlineEntry;
  readonly depth: number;
  readonly key: string;
}

function flattenOutline(entries: readonly OutlineEntry[], depth = 0, prefix = '', out: FlatOutlineEntry[] = []): FlatOutlineEntry[] {
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!entry) continue;
    const key = `${prefix}${index}:${entry.title}`;
    out.push({ entry, depth, key });
    if (entry.children.length > 0) flattenOutline(entry.children, depth + 1, `${key}/`, out);
  }
  return out;
}

const ContentsRow = React.memo(function ContentsRow({
  entry,
  depth,
  index,
  top,
  measureRef,
  go,
}: {
  readonly entry: OutlineEntry;
  readonly depth: number;
  readonly index: number;
  readonly top: number;
  readonly measureRef: (element: HTMLLIElement | null) => void;
  readonly go: (place: PagePlace) => void;
}): React.JSX.Element {
  return (
    <li
      ref={measureRef}
      data-index={index}
      className="asi-reader-side__tree-item"
      style={{ transform: `translateY(${top}px)`, ...(depth > 0 ? { paddingInlineStart: `${depth * OUTLINE_INDENT_PX}px` } : undefined) }}
    >
      <button type="button" className="asi-reader-side__row" disabled={entry.page === null} onClick={() => entry.page !== null && go({ page: entry.page, top: entry.top })}>
        <span className="asi-reader-side__text">{entry.title || t('reader.contents.untitled')}</span>
        {entry.page !== null && <span className="asi-reader-side__page">{entry.page + 1}</span>}
      </button>
    </li>
  );
});

/** The outline, virtualized so books with hundreds of entries mount only visible rows; an entry turns to its page and height. */
function Contents({ entries, scroller, go }: { entries: readonly OutlineEntry[]; scroller: RefObject<HTMLDivElement | null>; go: (place: PagePlace) => void }): React.JSX.Element {
  const flat = useMemo(() => flattenOutline(entries), [entries]);
  const rows = useVirtualizer({
    count: flat.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => OUTLINE_ROW_HEIGHT,
    overscan: 6,
    initialRect: INITIAL_OUTLINE_RECT,
    observeElementRect: observeOutlineScroller,
    measureElement: (element) => layoutHeight(element, OUTLINE_ROW_HEIGHT),
    getItemKey: (index) => flat[index]?.key ?? index,
  });
  return (
    <ul className="asi-reader-side__tree asi-reader-side__tree--virtual" style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map((row) => {
        const item = flat[row.index];
        if (!item) return null;
        return (
          <ContentsRow
            key={row.key}
            entry={item.entry}
            depth={item.depth}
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

/** A highlight's link: the page and its box in PDF user space, once the page's matrix is known. */
export async function highlightLink(job: ReturnType<typeof useBookSession>, link: (subpath: string, page: number) => string | null, highlight: Highlight): Promise<string | null> {
  const toPage = await job.reader.page(highlight.page).then((page) => page.toPage, () => null);
  const box = unionAll(highlight.rects);
  const rect = box && toPage ? userRectOf(box, toPage) : null;
  return rect ? link(highlightSubpath(highlight.page, rect, highlight.color), highlight.page) : null;
}

interface HighlightRowProps {
  readonly highlight: Highlight;
  readonly naming: boolean;
  /** Its link, made ready for a drag: worked out as the pointer or the focus reaches the row. */
  readonly link: string | null;
  readonly onPrepare: () => void;
  readonly onGo: () => void;
  readonly onName: () => void;
  readonly onNamed: (name: string | null) => void;
}

/**
 * One highlight: its colour and its name (the user's, else its text), which lead to its place and drag out as its link,
 * or its name being typed; the way to rename it shows while the row is pointed at.
 */
function HighlightRow({ highlight, naming, link, onPrepare, onGo, onName, onNamed }: HighlightRowProps): React.JSX.Element {
  const focus = useFocusAfterNaming(naming);
  const rename = t('reader.highlights.rename');
  const swatch = <span className="asi-reader-side__swatch" aria-hidden="true" />;
  return (
    <div className="asi-book-marks__row asi-reader-side__highlight" data-color={highlight.color} data-naming={naming || undefined}>
      {naming ? (
        <div className="asi-reader-side__row asi-book-marks__naming">
          {swatch}
          <NameField
            given={highlight.name ?? ''}
            label={t('reader.highlights.name')}
            placeholder={highlight.text}
            onNamed={(name, by) => {
              focus.ended(by);
              onNamed(name);
            }}
          />
        </div>
      ) : (
        <button ref={focus.row} type="button" className="asi-reader-side__row" draggable onPointerEnter={onPrepare} onFocus={onPrepare} onDragStart={(event) => dragLink(event, link)} onClick={onGo}>
          {swatch}
          <span className="asi-reader-side__text">{highlight.name ?? highlight.text}</span>
        </button>
      )}
      {!naming && (
        <LabelTooltip label={rename}>
          <Button type="button" variant="ghost" size="icon" className="asi-book-marks__action" aria-label={rename} onClick={onName}><Pencil aria-hidden /></Button>
        </LabelTooltip>
      )}
    </div>
  );
}

/**
 * The highlights by page. One turns to its place and shows where it is, without opening what a press on the highlight
 * itself opens (its colours, its link, removing it).
 */
function Highlights({ go }: { go: (place: PagePlace) => void }): React.JSX.Element {
  const job = useBookSession();
  const { link } = useReader();
  const highlights = useStore(job.reader.store, (record) => record.highlights);
  const [links, setLinks] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [naming, setNaming] = useState<string | null>(null);
  if (highlights.length === 0) return <p className="asi-book-marks__empty">{t('reader.highlights.empty')}</p>;
  const sorted = [...highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.[1] ?? 0) - (b.rects[0]?.[1] ?? 0));
  // A row's link is worked out as the pointer reaches it, so a drag has it at once.
  const prepare = (highlight: Highlight): void => {
    if (links.has(highlight.id)) return;
    void highlightLink(job, link, highlight).then((made) => setLinks((current) => new Map(current).set(highlight.id, made)));
  };
  return (
    <ul className="asi-reader-side__list">
      {sorted.map((highlight, index) => (
        <li key={highlight.id}>
          {(index === 0 || sorted[index - 1]?.page !== highlight.page) && <p className="asi-reader-side__heading">{t('book.find.page', { page: highlight.page + 1 })}</p>}
          <HighlightRow
            highlight={highlight}
            naming={naming === highlight.id}
            link={links.get(highlight.id) ?? null}
            onPrepare={() => prepare(highlight)}
            onGo={() => go({ page: highlight.page, top: highlight.rects[0]?.[1] ?? null, focus: { type: 'flash', page: highlight.page, rects: highlight.rects } })}
            onName={() => setNaming(highlight.id)}
            onNamed={(name) => {
              if (name !== null) job.reader.edit({ type: 'nameHighlight', id: highlight.id, name });
              setNaming(null);
            }}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * The reader's side panel: the contents (where the PDF has an outline), the bookmarks and the highlights. `onWent`
 * follows a pick that turned the pages; `naming` shows the bookmarks with one's name to be typed. Under a tool's list
 * (`covered`) it keeps its list and its scroll, unseen and out of reach, for when the tool goes.
 */
export function ReaderSide({ statblocks, onWent, naming = null, covered = false }: { statblocks: readonly StatblockName[]; onWent?: () => void; naming?: NamingBookmark | null; covered?: boolean }): React.JSX.Element {
  const job = useBookSession();
  const reader = useReader();
  const scroller = useRef<HTMLDivElement>(null);
  const go = useCallback((place: PagePlace): void => {
    reader.go(place);
    onWent?.();
  }, [reader, onWent]);
  const outline = job.document.info.outline;
  const lists: SideList[] = outline.length > 0 ? ['contents', 'bookmarks', 'highlights'] : ['bookmarks', 'highlights'];
  const [chosen, setChosen] = useState<SideList>(naming ? 'bookmarks' : lists[0] ?? 'bookmarks');
  // A page newly bookmarked shows the bookmarks, where its name is typed.
  const [asked, setAsked] = useState(naming);
  if (naming !== asked) {
    setAsked(naming);
    if (naming) setChosen('bookmarks');
  }
  const list = lists.includes(chosen) ? chosen : 'bookmarks';
  return (
    <aside className="asi-reader-side" aria-label={t('reader.side.label')} data-covered={covered || undefined} inert={covered}>
      <SegmentedControl<SideList>
        compact
        className="asi-reader-side__tabs"
        ariaLabel={t('reader.side.label')}
        value={list}
        onChange={setChosen}
        options={lists.map((value) => ({ value, label: t(`reader.side.${value}`) }))}
      />
      <div ref={scroller} className="asi-reader-side__body">
        {list === 'contents' && <Contents entries={outline} scroller={scroller} go={go} />}
        {list === 'bookmarks' && <BookmarkList statblocks={statblocks} className="asi-reader-side__marks" naming={naming} {...(onWent && { onGo: onWent })} />}
        {list === 'highlights' && <Highlights go={go} />}
      </div>
    </aside>
  );
}
