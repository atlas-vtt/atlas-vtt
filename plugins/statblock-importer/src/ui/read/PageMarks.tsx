import React, { useMemo } from 'react';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { Highlight, ReaderLink, ReaderPage } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import { placed, type PageSize } from './placed';
import { findMarks, rectsOverlap } from './pageText';
import { useReader } from './ReaderContext';
import { MarkLayer, MarkShapes } from './MarkShapes';
import { pageHighlightShapes, shapesOf } from '../../read/pageHighlightShapes';

/** What the Read tab draws over a page: highlights, search matches and a place lit, under the text; links over it. */


function Boxes({ rects, page, className, ...data }: { rects: readonly Rect[]; page: PageSize; className: string } & Record<`data-${string}`, string | boolean | undefined>): React.JSX.Element {
  return <>{rects.map((rect) => <span key={rect.join(',')} className={className} style={placed(rect, page)} aria-hidden="true" {...data} />)}</>;
}

/** The page's highlights in their colours, each a shape of its own; the one whose popover is open stands out. */
export function HighlightMarks({ highlights, page }: { highlights: readonly Highlight[]; page: PageSize }): React.JSX.Element | null {
  const { focus } = useReader();
  const drawn = useMemo(() => pageHighlightShapes(highlights), [highlights]);
  if (drawn.length === 0) return null;
  return (
    <MarkLayer page={page} className="asi-reader-marks--highlights">
      {drawn.map((highlight) => (
        <MarkShapes key={highlight.id} shapes={highlight.shapes} className="asi-reader-mark" data-color={highlight.color} data-open={(focus.kind === 'highlight' && focus.id === highlight.id) || undefined} />
      ))}
    </MarkLayer>
  );
}

/** Every match of the search on the page; the one gone to stands out. */
export function FindMarks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { mark } = useReader();
  const query = mark?.query ?? '';
  const marks = useMemo(() => (query ? findMarks(data, query) : []), [data, query]);
  const target = mark?.hit?.page === pageIndex ? mark.hit : null;
  const targetRects = target?.rects && target.rects.length > 0 ? target.rects : null;
  return (
    <>
      {marks.map((rects, index) => {
        const current = target !== null && (targetRects ? rects.some((box) => targetRects.some((each) => rectsOverlap(box, each))) : index === target.index);
        return <Boxes key={index} rects={rects} page={page} className="asi-reader-found" data-current={current || undefined} />;
      })}
    </>
  );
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
  const label = target.kind === 'url' ? target.url : t('reader.link.toPage', { page: target.page + 1 });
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
