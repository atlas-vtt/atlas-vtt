import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { PlaceInbox } from '../../read/placeInbox';
import { usePanel } from '../panel/PanelContext';
import { NARROW_PX } from '../panel/usePanelLayout';
import { PagesProvider } from '../read/PagesContext';
import { PageTurnProvider, useSettingsPageTurns } from '../read/PageTurnContext';
import { pageTurnSounds } from '../read/pageTurnSound';
import { ReaderView } from '../read/ReaderView';
import { useBookPages, useStatblockNames } from '../panel/useBookPages';

/** Whether the box is too narrow for two pages, by the rule a floating panel follows; known at once from `width`, then followed. */
function useNarrow(root: RefObject<HTMLElement | null>, width: number): boolean {
  const [narrow, setNarrow] = useState(width > 0 && width < NARROW_PX);
  useLayoutEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    if (!element || !view || !('ResizeObserver' in view)) return undefined;
    const resized = new view.ResizeObserver(() => setNarrow(element.clientWidth > 0 && element.clientWidth < NARROW_PX));
    resized.observe(element);
    return () => resized.disconnect();
  }, [root]);
  return narrow;
}

/**
 * The reader alone, for reading in a box of Atlas's DM screen (`width` wide as it is shown): the pages, the reader's bar
 * and side panel, its marks and their popovers, and its page turns, with none of the panel's tools, window buttons or
 * book only. One page where two do not fit, as a narrow panel shows. Its room and zoom (from `zoom`, told `onZoom`) are
 * its own, and so is the page it is turned to; it opens on the page the book was left on in any view, and its marks are
 * the book's, as every view of it shows them.
 */
export function ScreenReader({ width, zoom, onZoom }: { width: number; zoom: number | null; onZoom: (zoom: number) => void }): React.JSX.Element {
  const { session: job, settings } = usePanel();
  const root = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(root, width);
  // Its own rule, by the box's width: the book's panel's choice of one page or two is the panel's.
  const { viewer, pages } = useBookPages(job, narrow ? 'single' : 'spread', zoom);
  useEffect(() => {
    onZoom(viewer.zoom);
  }, [onZoom, viewer.zoom]);
  const turns = useSettingsPageTurns(settings, pageTurnSounds, root);
  const statblocks = useStatblockNames(job);
  // No link is followed into this view: links open the book's panel.
  const inbox = useMemo(() => new PlaceInbox(), []);
  return (
    <PagesProvider value={pages}>
      <PageTurnProvider value={turns}>
        <div
          ref={root}
          className="asi-screen-book"
          data-narrow={narrow || undefined}
          tabIndex={-1}
          // A press anywhere in the book gives it the keys, which Atlas hears only from inside its box.
          onPointerDownCapture={(event) => {
            const element = event.currentTarget;
            if (!element.contains(element.ownerDocument.activeElement)) element.focus({ preventScroll: true });
          }}
        >
          <ReaderView inbox={inbox} compact={narrow} floating={false} statblocks={statblocks} roomKey="screen" />
        </div>
      </PageTurnProvider>
    </PagesProvider>
  );
}
