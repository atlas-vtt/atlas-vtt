import React, { useRef } from 'react';
import type { Rect } from '../../../geometry/rect';
import { unionAll } from '../../../geometry/rect';
import { boxesOf } from '../../../scanJob/book/ground';
import { regionOf } from '../../../scanJob/fieldRegions';
import { placed, type PageSize } from '../../read/placed';
import { useBookView, useDraft } from './BookContext';
import { FieldHighlight } from './PageOverlays';
import { useRevealed } from './revealPlace';
import { useStatblocksInView } from './shownStatblock';
import { useSubject } from './useSubject';

/** The place on its page the view turned to, brought into the view where the spread is zoomed in past it. */
function Place({ rect, size, turned }: { rect: Rect; size: PageSize; turned: boolean }): React.JSX.Element {
  const place = useRef<HTMLDivElement>(null);
  useRevealed(place, turned);
  return <div ref={place} className="asi-teach-place" style={placed(rect, size)} aria-hidden="true" />;
}

/**
 * What the question in the strip (`Question`) is about, on its page: the frame of the statblock asked about, or that of
 * one a value of which was read nowhere, so the eye knows where to look, and where the value asked about was read, lit
 * while the pointer is on no other value. Nothing here covers the page.
 */
export function TeachOverlay({ page, size }: { page: number; size: PageSize }): React.JSX.Element | null {
  const { viewer } = useBookView();
  const draft = useDraft();
  const subject = useSubject(viewer);
  const { shown } = useStatblocksInView();
  if (viewer.mode !== 'statblocks') return null;
  const about = subject ? draft.statblocks.find((statblock) => statblock.id === subject.statblockId) ?? null : null;
  const rects = about && subject && subject.kind !== 'box' ? regionOf(about, subject.key) ?? [] : [];
  const region = unionAll(rects);
  const framed = about && !region ? boxesOf(about).parts.filter((part) => part.page === page) : [];
  const place = region && about?.page === page ? region : shown?.page === page ? shown.rect : null;
  return (
    <>
      {framed.map((part, at) => <div key={at} className="asi-teach-asked" style={placed(part.rect, size)} aria-hidden="true" />)}
      {subject?.kind === 'value' && viewer.field === null && about?.page === page && <FieldHighlight rects={rects} page={size} />}
      {place && viewer.picked && <Place rect={place} size={size} turned={viewer.turn === page} />}
    </>
  );
}
