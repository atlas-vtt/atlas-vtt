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
import type { HighlightShape } from '../../read/highlightShape';
import { pageHighlightShapes, shapesOf } from '../../read/pageHighlightShapes';

/** What the Read tab draws over a page: highlights, search matches and a place lit, under the text; links over it. */

/** The page's highlights in their colours, each a shape of its own; the one pointed at, pressed or open stands out. */
export function HighlightMarks({ highlights, page, over = null, pressed = null }: { highlights: readonly Highlight[]; page: PageSize; over?: string | null; pressed?: string | null }): React.JSX.Element | null {
  const { focus } = useReader();
  const drawn = useMemo(() => pageHighlightShapes(highlights), [highlights]);
  if (drawn.length === 0) return null;
  return (
    <MarkLayer page={page} className="asi-reader-marks--highlights">
      {drawn.map((highlight) => (
        <MarkShapes key={highlight.id} shapes={highlight.shapes} className="asi-reader-mark" data-color={highlight.color} data-over={over === highlight.id || undefined} data-pressed={pressed === highlight.id || undefined} data-open={(focus.kind === 'highlight' && focus.id === highlight.id) || undefined} />
      ))}
      {highlights.map((highlight, at) => (highlight.note ? <NoteSign key={highlight.id} shape={drawn[at]?.shapes[0]} color={highlight.color} /> : null))}
    </MarkLayer>
  );
}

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
 * That a highlight carries a note: a small dot in its colour, deeper, in the room beside the end of its first line. The
 * page's own: no picture of the page (a turning leaf, a picture shown to players) shows it.
 */
function NoteSign({ shape, color }: { shape: HighlightShape | undefined; color: string }): React.JSX.Element | null {
  const corner = shape?.corners[1];
  if (!shape || !corner || corner.radius <= 0) return null;
  return <circle className="asi-reader-mark__note" data-color={color} cx={shape.bounds[2] - corner.radius * 0.5} cy={shape.bounds[1] + corner.radius * 1.5} r={corner.radius * 0.32} />;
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
export function FindMarks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { mark } = useReader();
  const query = mark?.query ?? '';
  const also = mark?.also;
  const marks = useMemo(() => (query ? findMarks(data, query, also) : []), [data, query, also]);
  if (!mark || marks.length === 0) return null;
  const current = currentMark(marks, mark.hit?.page === pageIndex ? mark.hit : null);
  const layer = (
    <MarkLayer page={page} className="asi-reader-marks--found">
      {marks.map((rects, index) => <MarkShapes key={index} shapes={shapesOf(rects)} className="asi-reader-found" data-current={index === current || undefined} />)}
    </MarkLayer>
  );
  if (mark.since === null) return <div className="asi-reader-found-fade" data-standing>{layer}</div>;
  return <FoundFade key={mark.since} since={mark.since}>{layer}</FoundFade>;
}

/** The place a link named, lit for a moment. */
export function FlashMarks({ pageIndex, page }: { pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { focus } = useReader();
  if (focus.kind !== 'flash' || focus.page !== pageIndex) return null;
  return (
    <MarkLayer page={page} className="asi-reader-marks--flash">
      <MarkShapes shapes={shapesOf(focus.rects)} className="asi-reader-flash" />
    </MarkLayer>
  );
}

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

export function PageLinks({ data, page }: { data: ReaderPage; page: PageSize }): React.JSX.Element {
  return <>{data.links.map((link) => <PageLink key={`${link.rect.join(',')}|${link.target.kind === 'url' ? link.target.url : link.target.page}`} link={link} page={page} />)}</>;
}
