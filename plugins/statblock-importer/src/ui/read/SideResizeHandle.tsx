import React, { useEffect, useId, useRef } from 'react';
import { t } from '../../i18n';
import { clampSideWidth, maxSideWidth, SIDE_WIDTH } from './sideWidth';
import type { SideWidthControl } from './useSideWidth';

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  readonly room: number;
  readonly sign: number;
  readonly doc: Document;
  readonly win: Window | null;
  readonly handle: HTMLDivElement;
  readonly blockSelection: (event: Event) => void;
  width: number;
  appliedWidth: number;
  frame: number;
}

/**
 * The right edge of the reader's left sidebar: dragged, it widens or narrows the sidebar (and keeps Zen mode open);
 * double-clicked, it resets to the default width; focused, ArrowLeft / ArrowRight / Home / End adjust the width.
 * Uses `aria-labelledby` rather than `aria-label` so Obsidian shows no native tooltip over the drag edge.
 */
export function SideResizeHandle({ sideWidth }: { readonly sideWidth: SideWidthControl }): React.JSX.Element {
  const drag = useRef<Drag | null>(null);
  const labelId = useId();

  useEffect(() => () => {
    const current = drag.current;
    if (!current) return;
    if (current.frame) current.win?.cancelAnimationFrame(current.frame);
    current.doc.removeEventListener('selectstart', current.blockSelection);
    drag.current = null;
  }, []);

  const flushWidth = (current: Drag): void => {
    if (current.appliedWidth === current.width) return;
    current.appliedWidth = current.width;
    sideWidth.apply(current.width);
    current.handle.setAttribute('aria-valuenow', String(current.width));
  };

  const end = (event: React.PointerEvent<HTMLDivElement>, keep: boolean): void => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (current.frame) current.win?.cancelAnimationFrame(current.frame);
    current.doc.removeEventListener('selectstart', current.blockSelection);
    delete event.currentTarget.dataset.dragging;
    delete event.currentTarget.dataset.atlasPanelHold;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!keep) {
      const reverted = clampSideWidth(sideWidth.stored, current.room, sideWidth.overlay, sideWidth.endDocked);
      sideWidth.apply(reverted);
      event.currentTarget.setAttribute('aria-valuenow', String(reverted));
    } else {
      flushWidth(current);
      if (current.width !== current.startWidth) sideWidth.commit(current.width);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const host = sideWidth.host();
    const room = host?.clientWidth ?? 0;
    const win = event.currentTarget.ownerDocument.defaultView;
    const sign = host && win && win.getComputedStyle(host).direction === 'rtl' ? -1 : 1;
    const current = clampSideWidth(sideWidth.stored, room, sideWidth.overlay, sideWidth.endDocked);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = current + sign * SIDE_WIDTH.step;
    else if (event.key === 'ArrowLeft') next = current - sign * SIDE_WIDTH.step;
    else if (event.key === 'Home') next = SIDE_WIDTH.min;
    else if (event.key === 'End') next = maxSideWidth(room, sideWidth.overlay, sideWidth.endDocked);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = clampSideWidth(next, room, sideWidth.overlay, sideWidth.endDocked);
    sideWidth.apply(clamped);
    sideWidth.commit(clamped);
  };

  return (
    <>
      <div
        className="asi-reader-side__resize"
        role="separator"
        aria-orientation="vertical"
        aria-labelledby={labelId}
        aria-valuemin={SIDE_WIDTH.min}
        aria-valuemax={sideWidth.max}
        aria-valuenow={sideWidth.shown}
        tabIndex={0}
        data-atlas-no-drag=""
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          const host = sideWidth.host();
          const room = host?.clientWidth ?? 0;
          const doc = event.currentTarget.ownerDocument;
          const win = doc.defaultView;
          const sign = host && win && win.getComputedStyle(host).direction === 'rtl' ? -1 : 1;
          const start = clampSideWidth(sideWidth.stored, room, sideWidth.overlay, sideWidth.endDocked);
          const blockSelection = (selectEvent: Event): void => {
            selectEvent.preventDefault();
          };
          doc.addEventListener('selectstart', blockSelection);
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.dataset.dragging = '';
          event.currentTarget.dataset.atlasPanelHold = '';
          drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: start, room, sign, doc, win, handle: event.currentTarget, blockSelection, width: start, appliedWidth: start, frame: 0 };
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (!current || current.pointerId !== event.pointerId) return;
          const next = clampSideWidth(current.startWidth + current.sign * (event.clientX - current.startX), current.room, sideWidth.overlay, sideWidth.endDocked);
          if (next === current.width) return;
          current.width = next;
          // Apply the first move in a frame immediately and coalesce higher-rate pointer moves into the next animation frame.
          if (current.frame) return;
          flushWidth(current);
          if (current.win?.requestAnimationFrame) {
            current.frame = current.win.requestAnimationFrame(() => {
              current.frame = 0;
              if (drag.current === current) flushWidth(current);
            });
          }
        }}
        onPointerUp={(event) => end(event, true)}
        onPointerCancel={(event) => end(event, false)}
        onLostPointerCapture={(event) => end(event, false)}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          sideWidth.reset();
        }}
        onKeyDown={onKeyDown}
      />
      <span id={labelId} hidden>{t('reader.side.resize')}</span>
    </>
  );
}
