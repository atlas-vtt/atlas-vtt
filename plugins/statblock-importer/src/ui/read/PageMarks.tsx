import { usePageNumbers } from './PageNumbersContext';
import React, { useMemo, useState } from 'react';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { Highlight, ReaderLink, ReaderPage } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import { placed, type PageSize } from './placed';
import { findMarks, rectsOverlap } from './pageText';
import type { FindMarkHit } from './BookFind';
import { useReader } from './ReaderContext';
import { MarkLayer, MarkShapes } from './MarkShapes';
import { pageHighlightShapes, shapesOf, type DrawnHighlight } from '../../read/pageHighlightShapes';

/** What the Read tab draws over a page: highlights, search matches and a place lit, under the text; links over it. */

const drawnByHighlights = new WeakMap<readonly Highlight[], readonly DrawnHighlight[]>();
const NO_DRAWN: readonly DrawnHighlight[] = [];

/**
 * Shares one `pageHighlightShapes` computation per page's `highlights` array across `HighlightMarks` and
 * `HighlightNoteBadges` so hover/focus renders and sibling overlays neither recompute shapes nor thrash the neighbor cache.
 */
export function cachedPageHighlightShapes(highlights: readonly Highlight[]): readonly DrawnHighlight[] {
  if (highlights.length === 0) return NO_DRAWN;
  let drawn = drawnByHighlights.get(highlights);
  if (!drawn) {
    drawn = pageHighlightShapes(highlights);
    drawnByHighlights.set(highlights, drawn);
  }
  return drawn;
}

/** `job.document.pageSize(page)` returns a fresh `{ width, height }` object on each render; compare by value. */
export const samePageSize = (a: PageSize, b: PageSize): boolean => a.width === b.width && a.height === b.height;

/** The page's highlights in their colours, each a shape of its own; the one pointed at, pressed or open stands out. */
export const HighlightMarks = React.memo(function HighlightMarks({ highlights, page, over = null, pressed = null }: { highlights: readonly Highlight[]; page: PageSize; over?: string | null; pressed?: string | null }): React.JSX.Element | null {
  const { focus } = useReader();
  const drawn = useMemo(() => cachedPageHighlightShapes(highlights), [highlights]);
  if (drawn.length === 0) return null;
  return (
    <MarkLayer page={page} className="asi-reader-marks--highlights">
      {drawn.map((highlight) => (
        <MarkShapes key={highlight.id} shapes={highlight.shapes} className="asi-reader-mark" data-color={highlight.color} data-over={over === highlight.id || undefined} data-pressed={pressed === highlight.id || undefined} data-open={(focus.kind === 'highlight' && focus.id === highlight.id) || undefined} />
      ))}
    </MarkLayer>
  );
}, (prev, next) => prev.highlights === next.highlights && prev.over === next.over && prev.pressed === next.pressed && samePageSize(prev.page, next.page));

/** Points over a place a contents entry names within which its title may still stand. */
const TITLE_SLACK = 30;

/** Which of the page's matches is the result gone to; `-1` for none. */
function currentMark(marks: readonly (readonly Rect[])[], target: FindMarkHit | null): number {
  if (!target) return -1;
  const { rects, top } = target;
  if (rects && rects.length > 0) return marks.findIndex((boxes) => boxes.some((box) => rects.some((each) => rectsOverlap(box, each))));
  if (top !== undefined) {
    const under = marks.findIndex((boxes) => (boxes[0]?.[3] ?? -Infinity) >= top - TITLE_SLACK);
    if (under >= 0) return under;
  }
  return target.index;
}

/**
 * What fades the matches out after their time. The time runs from when the result was gone to (`since`), not from
 * when this page came to show them: a page turned to later starts as far into it as the others are.
 */
function FoundFade({ since, children }: { since: number; children: React.ReactNode }): React.JSX.Element {
  const [delay] = useState(() => Math.min(0, since - performance.now()));
  return <div className="asi-reader-found-fade" style={{ animationDelay: `${Math.round(delay)}ms` }}>{children}</div>;
}

/**
 * Every match of the search on the page: while the query is typed, standing; after a result was gone to, the one gone
 * to set apart, for a while, then they fade and are gone. Another result gone to meanwhile shows them anew, from the start.
 */
export const FindMarks = React.memo(function FindMarks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { mark } = useReader();
  const query = mark?.query ?? '';
  const also = mark?.also;
  const marks = useMemo(() => (query ? findMarks(data, query, also) : []), [data, query, also]);
  const shaped = useMemo(() => marks.map((rects) => shapesOf(rects)), [marks]);
  if (!mark || marks.length === 0) return null;
  const current = currentMark(marks, mark.hit?.page === pageIndex ? mark.hit : null);
  const layer = (
    <MarkLayer page={page} className="asi-reader-marks--found">
      {shaped.map((shapes, index) => <MarkShapes key={index} shapes={shapes} className="asi-reader-found" data-current={index === current || undefined} />)}
    </MarkLayer>
  );
  if (mark.since === null) return <div className="asi-reader-found-fade" data-standing>{layer}</div>;
  return <FoundFade key={mark.since} since={mark.since}>{layer}</FoundFade>;
}, (prev, next) => prev.data === next.data && prev.pageIndex === next.pageIndex && samePageSize(prev.page, next.page));

/** The place a link named, lit for a moment, or the page's part of a printed statblock, outlined. */
export const FlashMarks = React.memo(function FlashMarks({ pageIndex, page }: { pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { focus } = useReader();
  if (focus.kind === 'frame') {
    const parts = focus.parts.filter((part) => part.page === pageIndex);
    return parts.length === 0 ? null : (
      <MarkLayer page={page} className="asi-reader-marks--frame">
        {parts.map(({ rect: [x0, y0, x1, y1] }, at) => <rect key={at} className="asi-reader-frame" x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={3} />)}
      </MarkLayer>
    );
  }
  if (focus.kind !== 'flash' || focus.page !== pageIndex) return null;
  return (
    <MarkLayer page={page} className="asi-reader-marks--flash">
      <MarkShapes shapes={shapesOf(focus.rects)} className="asi-reader-flash" />
    </MarkLayer>
  );
}, (prev, next) => prev.pageIndex === next.pageIndex && samePageSize(prev.page, next.page));

/** One of the PDF's links: to a page of the book, or out to a website, whose address shows on hover. */
function PageLink({ link, page }: { link: ReaderLink; page: PageSize }): React.JSX.Element {
  const { go } = useReader();
  const { target } = link;
  const numbers = usePageNumbers();
  const label = target.kind === 'url' ? target.url : t('reader.link.toPage', { page: numbers.label(target.page) });
  return (
    <LabelTooltip label={label}>
      <button
        type="button"
        className="asi-reader-link"
        style={placed(link.rect, page)}
        aria-label={label}
        onClick={() => {
          if (target.kind === 'url') window.open(target.url);
          else go({ page: target.page, top: target.top });
        }}
      />
    </LabelTooltip>
  );
}

export const PageLinks = React.memo(function PageLinks({ data, page }: { data: ReaderPage; page: PageSize }): React.JSX.Element {
  return <>{data.links.map((link) => <PageLink key={`${link.rect.join(',')}|${link.target.kind === 'url' ? link.target.url : link.target.page}`} link={link} page={page} />)}</>;
}, (prev, next) => prev.data === next.data && samePageSize(prev.page, next.page));
