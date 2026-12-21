import React, { useCallback, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { ALL_CONTENTS, contentsChoices, contentsOf, type ContentsView } from '../../read/contentsViews';
import { searchWords } from '../../read/sideSearch';
import { SegmentedControl } from '../common/primitives';
import { BookmarkList, type NamingBookmark } from './BookmarkButtons';
import { ContentsFilter } from './ContentsFilter';
import { useBookSession, usePanel } from '../panel/PanelContext';
import { useReader, type PagePlace } from './ReaderContext';
import { SideContents } from './SideContents';
import { SideHighlights } from './SideHighlights';
import { SidePages } from './SidePages';
import { SideSearch, type SideList } from './SideSearch';
import { SCROLL_AREA } from '../kit/scrollArea';
import { barMark } from '../../panels/zenBars';

/** What the search of each of the side panel's lists holds. */
export type SideQueries = Readonly<Record<SideList, string>>;

export const NO_QUERIES: SideQueries = { contents: '', pages: '', bookmarks: '', highlights: '' };

/** A row of the list that takes the focus: the first is where ArrowDown leads from the search. */
const ROW = '.asi-reader-side__row:not(:disabled), .asi-book-marks__go';

/**
 * The reader's side panel: the contents (where the PDF has an outline), the pages, the bookmarks and the highlights, each
 * with its own search, whose text the view keeps (`queries`) as the panel closes and opens. `onWent` follows a pick that
 * turned the pages; `naming` shows the bookmarks with one's name to be typed. A tool on the pages takes nothing of it.
 */
export function ReaderSide({ statblocks, queries, onQuery, onWent, naming = null }: { statblocks: readonly StatblockName[]; queries: SideQueries; onQuery: (list: SideList, query: string) => void; onWent?: () => void; naming?: NamingBookmark | null }): React.JSX.Element {
  const job = useBookSession();
  const { kept } = usePanel();
  const reader = useReader();
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const go = useCallback((place: PagePlace): void => {
    reader.go(place);
    onWent?.();
  }, [reader, onWent]);
  const outline = job.document.info.outline;
  const lists: SideList[] = outline.length > 0 ? ['contents', 'pages', 'bookmarks', 'highlights'] : ['pages', 'bookmarks', 'highlights'];
  // The list last picked, as the book's next view finds it (`keptView.ts`).
  const [chosen, setChosen] = useState<SideList>(naming ? 'bookmarks' : (kept?.list && lists.includes(kept.list) ? kept.list : lists[0]) ?? 'bookmarks');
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
  const list = lists.includes(chosen) ? chosen : 'bookmarks';
  const query = queries[list];
  const words = useMemo(() => searchWords(query), [query]);
  // What of the outline the contents show, for as long as the panel is open.
  const [view, setView] = useState<ContentsView>(ALL_CONTENTS);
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
        options={lists.map((value) => ({ value, label: t(`reader.side.${value}`) }))}
      />
      <SideSearch
        ref={field}
        key={list}
        list={list}
        value={query}
        onChange={(text) => onQuery(list, text)}
        onEnter={() => scroller.current?.querySelector<HTMLElement>('[data-match]:not(:disabled)')?.click()}
        onDown={() => firstRow()?.focus()}
        end={list === 'contents' ? <ContentsFilter choices={choices} view={view} onView={setView} /> : null}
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
        {list === 'contents' && <SideContents key={view.kind === 'index' ? `index-${view.at}` : view.kind} scope={view.kind === 'index' ? `index-${view.at}/` : ''} entries={contents} words={words} scroller={scroller} go={go} />}
        {list === 'pages' && <SidePages words={words} scroller={scroller} go={go} />}
        {list === 'bookmarks' && <BookmarkList statblocks={statblocks} className="asi-reader-side__marks" naming={naming} words={words} {...(onWent && { onGo: onWent })} />}
        {list === 'highlights' && <SideHighlights words={words} go={go} />}
      </div>
    </aside>
  );
}
