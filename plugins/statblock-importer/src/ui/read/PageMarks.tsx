import React, { useMemo } from 'react';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { Highlight, ReaderLink, ReaderPage } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import { placed, type PageSize } from './placed';
import { findMarks } from './pageText';
import { useReader } from './ReaderContext';

/** What the Read tab draws over a page: highlights, search matches and a place lit, under the text; links over it. */

function Boxes({ rects, page, className, ...data }: { rects: readonly Rect[]; page: PageSize; className: string } & Record<`data-${string}`, string | boolean | undefined>): React.JSX.Element {
  return <>{rects.map((rect) => <span key={rect.join(',')} className={className} style={placed(rect, page)} aria-hidden="true" {...data} />)}</>;
}

/** The page's highlights in their colours; the one whose popover is open stands out. */
export function HighlightMarks({ highlights, page }: { highlights: readonly Highlight[]; page: PageSize }): React.JSX.Element {
  const { focus } = useReader();
  return (
    <>
      {highlights.map((highlight) => (
        <Boxes key={highlight.id} rects={highlight.rects} page={page} className="asi-reader-mark" data-color={highlight.color} data-open={(focus.kind === 'highlight' && focus.id === highlight.id) || undefined} />
      ))}
    </>
  );
}

/** Every match of the search on the page; the one gone to stands out. */
export function FindMarks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { mark } = useReader();
  const query = mark?.query ?? '';
  const marks = useMemo(() => (query ? findMarks(data, query) : []), [data, query]);
  const current = mark?.hit?.page === pageIndex ? mark.hit.index : -1;
  return <>{marks.map((rects, index) => <Boxes key={index} rects={rects} page={page} className="asi-reader-found" data-current={index === current || undefined} />)}</>;
}

/** The place a link named, lit for a moment. */
export function FlashMarks({ pageIndex, page }: { pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { focus } = useReader();
  if (focus.kind !== 'flash' || focus.page !== pageIndex) return null;
  return <Boxes rects={focus.rects} page={page} className="asi-reader-flash" />;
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
