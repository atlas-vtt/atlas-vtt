import React, { useEffect, useId, useRef } from 'react';
import { t } from '../../i18n';
import { clampSideWidth, maxSideWidth, SIDE_WIDTH } from './sideWidth';
import type { SideWidthControl } from './useSideWidth';

interface Drag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
  readonly sign: number;
  readonly doc: Document;
  readonly blockSelection: (event: Event) => void;
  width: number;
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
    current.doc.removeEventListener('selectstart', current.blockSelection);
    drag.current = null;
  }, []);

  const end = (event: React.PointerEvent<HTMLDivElement>, keep: boolean): void => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    current.doc.removeEventListener('selectstart', current.blockSelection);
    delete event.currentTarget.dataset.dragging;
    delete event.currentTarget.dataset.atlasPanelHold;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const room = sideWidth.host()?.clientWidth ?? 0;
    if (!keep) {
      const reverted = clampSideWidth(sideWidth.stored, room, sideWidth.overlay, sideWidth.endDocked);
      sideWidth.apply(reverted);
      event.currentTarget.setAttribute('aria-valuenow', String(reverted));
    } else if (current.width !== current.startWidth) {
      sideWidth.commit(current.width);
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
          drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: start, sign, doc, blockSelection, width: start };
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (!current || current.pointerId !== event.pointerId) return;
          const room = sideWidth.host()?.clientWidth ?? 0;
          current.width = clampSideWidth(current.startWidth + current.sign * (event.clientX - current.startX), room, sideWidth.overlay, sideWidth.endDocked);
          sideWidth.apply(current.width);
          event.currentTarget.setAttribute('aria-valuenow', String(current.width));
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
