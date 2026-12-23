import React, { useCallback, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { contentsChoices, contentsOf, resolveContentsView, type ContentsView } from '../../read/contentsViews';
import { searchWords } from '../../read/sideSearch';
import { SegmentedControl } from '../common/primitives';
import { BookmarkList, type NamingBookmark } from './BookmarkButtons';
import { ContentsFilter } from './ContentsFilter';
import { useBookSession, usePanel } from '../panel/PanelContext';
import type { FindMark } from './BookFind';
import type { PagePlace } from './ReaderContext';
import { SideContents } from './SideContents';
import { SideHighlights } from './SideHighlights';
import { SidePages } from './SidePages';
import { SideResizeHandle } from './SideResizeHandle';
import { SideSearch, type SideList } from './SideSearch';
import type { SideWidthControl } from './useSideWidth';
import { SCROLL_AREA } from '../kit/scrollArea';
import { barMark } from '../../panels/zenBars';

/** What the search of each of the side panel's lists holds. */
export type SideQueries = Readonly<Record<SideList, string>>;

export const NO_QUERIES: SideQueries = { contents: '', bookmarks: '', highlights: '' };

const LISTS: readonly SideList[] = ['contents', 'bookmarks', 'highlights'];

/** A row of the list that takes the focus: the first is where ArrowDown leads from the search. */
const ROW = '.asi-reader-side__row:not(:disabled), .asi-book-marks__go';

interface ReaderSideProps {
  readonly statblocks: readonly StatblockName[];
  readonly queries: SideQueries;
  readonly onQuery: (list: SideList, query: string) => void;
  readonly contentsView: ContentsView | null;
  readonly onContentsView: (view: ContentsView) => void;
  readonly sideWidth: SideWidthControl;
  readonly onGo: (place: PagePlace) => void;
  readonly onMark?: (mark: FindMark | null) => void;
  readonly onSideUnmount?: () => void;
  readonly link: (subpath: string, page: number) => string | null;
  readonly onWent?: () => void;
  readonly naming?: NamingBookmark | null;
}

/**
 * The reader's side panel: contents (outline or page thumbnails, defaulting to thumbnails when a book has no outline),
 * bookmarks and highlights, each with its own search kept while the view lives. `onWent` follows a pick that turned
 * the pages; `naming` shows the bookmarks with one's name to be typed.
 */
export const ReaderSide = React.memo(function ReaderSide({ statblocks, queries, onQuery, contentsView, onContentsView, sideWidth, onGo, onMark, onSideUnmount, link, onWent, naming = null }: ReaderSideProps): React.JSX.Element {
  const job = useBookSession();
  const { kept } = usePanel();
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const go = useCallback((place: PagePlace): void => {
    onGo(place);
    onWent?.();
  }, [onGo, onWent]);
  const outline = job.document.info.outline;
  // The list last picked, as the book's next view finds it (`keptView.ts`).
  const [chosen, setChosen] = useState<SideList>(naming ? 'bookmarks' : (kept?.list && LISTS.includes(kept.list) ? kept.list : 'contents'));
  const pick = (picked: SideList): void => {
    setChosen(picked);
    if (kept) kept.list = picked;
  };
  // A page newly bookmarked shows the bookmarks, where its name is typed.
  const [asked, setAsked] = useState(naming);
  if (naming !== asked) {
    setAsked(naming);
    if (naming) setChosen('bookmarks');
  }
  const list = LISTS.includes(chosen) ? chosen : 'contents';
  const query = queries[list];
  const words = useMemo(() => searchWords(query), [query]);
  const view = useMemo(() => resolveContentsView(outline, contentsView), [outline, contentsView]);
  const choices = useMemo(() => contentsChoices(outline), [outline]);
  const contents = useMemo(() => contentsOf(outline, view), [outline, view]);
  const firstRow = (): HTMLElement | null => scroller.current?.querySelector<HTMLElement>(ROW) ?? null;
  return (
    // Docked beside the pages it runs up past the top row, and moves a floating panel as that row does.
    <aside className="asi-reader-side" aria-label={t('reader.side.label')} data-atlas-panel-drag="" {...barMark('side')}>
      <SegmentedControl<SideList>
        compact
        className="asi-reader-side__tabs"
        ariaLabel={t('reader.side.label')}
        value={list}
        onChange={pick}
        options={LISTS.map((value) => ({ value, label: t(`reader.side.${value}`) }))}
      />
      <SideSearch
        ref={field}
        key={list}
        list={list}
        {...(list === 'contents' && view.kind === 'pages' && { ariaLabel: t('reader.side.search.pages') })}
        value={query}
        onChange={(text) => onQuery(list, text)}
        onEnter={() => scroller.current?.querySelector<HTMLElement>('[data-match]:not(:disabled)')?.click()}
        onDown={() => firstRow()?.focus()}
        end={list === 'contents' ? <ContentsFilter choices={choices} view={view} onView={onContentsView} /> : null}
      />
      <div
        ref={scroller}
        className={`asi-reader-side__body ${SCROLL_AREA}`}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' || event.target !== firstRow()) return;
          // The key leads back to the search, and turns no page.
          event.preventDefault();
          event.stopPropagation();
          field.current?.focus();
        }}
      >
        {list === 'contents' && view.kind === 'pages' && <SidePages query={query} words={words} scroller={scroller} go={go} {...(onMark && { onMark })} {...(onSideUnmount && { onUnmount: onSideUnmount })} />}
        {list === 'contents' && view.kind !== 'pages' && <SideContents key={view.kind === 'index' ? `index-${view.at}` : view.kind} scope={view.kind === 'index' ? `index-${view.at}/` : ''} entries={contents} words={words} scroller={scroller} go={go} />}
        {list === 'bookmarks' && <BookmarkList statblocks={statblocks} className="asi-reader-side__marks" naming={naming} words={words} {...(onWent && { onGo: onWent })} />}
        {list === 'highlights' && <SideHighlights words={words} go={go} link={link} />}
      </div>
      <SideResizeHandle sideWidth={sideWidth} />
    </aside>
  );
});
