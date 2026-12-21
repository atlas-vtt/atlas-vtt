import React, { useId, useRef } from 'react';
import { t } from '../../../i18n';
import { clampStripWidth, STRIP_WIDTH, STRIP_WIDTH_PROPERTY } from './stripWidth';

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  width: number;
}

interface StripResizeHandleProps {
  /** The book's grid, whose custom property sets the strip's width. */
  readonly grid: React.RefObject<HTMLElement | null>;
  /** The width kept in the settings. */
  readonly width: number;
  /** Keeps a width the strip was dragged or set back to. */
  readonly onResize: (width: number) => void;
}

/**
 * The strip's left edge: dragged, it makes the strip wider or narrower, and a double click sets the
 * strip back to its default width. Like Obsidian's own sidebar edge it shows no tooltip, which would
 * open over the drag; its name is for screen readers.
 */
export function StripResizeHandle({ grid, width, onResize }: StripResizeHandleProps): React.JSX.Element {
  const drag = useRef<Drag | null>(null);
  const labelId = useId();
  // A drag writes straight to the grid, so the book is not rendered again on every move.
  const show = (shown: number): void => grid.current?.style.setProperty(STRIP_WIDTH_PROPERTY, `${shown}px`);
  const end = (event: React.PointerEvent<HTMLDivElement>, keep: boolean): void => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // A press that moved nothing keeps the width chosen, which a narrow tab may only be showing clamped.
    if (!keep) show(width);
    else if (current.width !== current.startWidth) onResize(current.width);
  };
  return (
    <>
      <div
        className="asi-book-resize"
        role="separator"
        aria-orientation="vertical"
        aria-labelledby={labelId}
        onPointerDown={(event) => {
          const room = grid.current?.clientWidth;
          if (event.button !== 0 || !room) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.dataset.dragging = '';
          const start = clampStripWidth(width, room);
          drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: start, width: start };
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          const room = grid.current?.clientWidth;
          if (!current || current.pointerId !== event.pointerId || !room) return;
          current.width = clampStripWidth(current.startWidth + current.startX - event.clientX, room);
          show(current.width);
        }}
        onPointerUp={(event) => end(event, true)}
        onPointerCancel={(event) => end(event, false)}
        onLostPointerCapture={(event) => end(event, false)}
        onDoubleClick={() => {
          show(STRIP_WIDTH.default);
          onResize(STRIP_WIDTH.default);
        }}
      />
      <span id={labelId} hidden>{t('book.strip.resize')}</span>
    </>
  );
}
