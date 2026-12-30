import React, { useRef } from 'react';
import { sameRect, type Rect } from '../../../geometry/rect';
import { CORNERS, EDGES, editBox, type BoxGrip } from '../../../read/boxEdit';
import { pointIn, type PagePoint } from '../../../read/spreads';
import type { PageSize } from '../../read/placed';
import { useExtraction } from '../useExtraction';
import { useBookView } from './BookContext';
import { sameOwner, type SquareOwner } from './viewerState';

/**
 * The edges and corners of a part of the picked statblock's frame, each held and drawn to where the frame should end; the
 * frame follows as it goes and is the statblock's once let go. Escape puts it back (the book's `cancel`).
 */
export function FrameGrips({ of, page, rect, size }: { of: Extract<SquareOwner, { kind: 'frame' }>; page: number; rect: Rect; size: PageSize }): React.JSX.Element {
  const { frames } = useExtraction();
  const { viewer, dispatch } = useBookView();
  const root = useRef<HTMLDivElement>(null);
  const held = viewer.edit && sameOwner(viewer.edit.of, of) ? viewer.edit : null;
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = root.current?.closest('.asi-book-page')?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const hold = (grip: BoxGrip) => (event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    root.current?.setPointerCapture(event.pointerId);
    dispatch({ type: 'editStart', of, page, grip, rect, at: pointAt(event) });
  };
  return (
    <div
      ref={root}
      className="asi-frame-grips"
      aria-hidden="true"
      onPointerMove={(event) => {
        if (held) dispatch({ type: 'editMove', at: pointAt(event) });
      }}
      onPointerUp={(event) => {
        if (!held) return;
        const next = editBox(held.rect, held.grip, held.from, pointAt(event), size, 'free');
        if (sameRect(next, held.rect)) {
          dispatch({ type: 'editEnd' });
          return;
        }
        frames.adjust(of.statblockId, of.part, next);
        dispatch({ type: 'boxed', id: of.statblockId });
      }}
      onPointerCancel={() => {
        if (held) dispatch({ type: 'cancel' });
      }}
    >
      {EDGES.map((edge) => <span key={edge} className="asi-frame-grips__edge" data-edge={edge} onPointerDown={hold(edge)} />)}
      {CORNERS.map((corner) => <span key={corner} className="asi-frame-grips__corner" data-corner={corner} onPointerDown={hold(corner)} />)}
    </div>
  );
}
