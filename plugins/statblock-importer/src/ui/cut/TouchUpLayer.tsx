import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { unionRect, type Rect } from '../../geometry/rect';
import { outlineBounds } from '../../tokens/figureOutline';
import type { Crop } from '../../scanJob/book/bookDraft';
import { pointIn } from '../../read/spreads';
import { placed, type PageSize } from '../read/placed';
import { useBookView, useDraft } from '../scan/book/BookContext';
import { useSpreadMover } from '../tools/toolHosts';
import { adds, cropOf, ownerName, type CutOwner } from './cutStage';
import { FigureMorph } from './FigureMorph';
import { TakenRings } from './PageTaking';
import { OutlineLines } from './FigureOutline';
import { useCutStage, useFigureOutcome, useFigureOutline } from './useCut';
import { useFigureSheet } from './useFigureSheet';
import { useTouchUp } from './useTouchUp';
import { useTwoFingers } from './useTwoFingers';

/** A figure smaller than this share of the view, its square with it, is zoomed to; it then takes `FILLS` of it. */
const SMALL = 0.6;
const FILLS = 0.86;
/** The room the bar takes at the view's top, in CSS pixels, the line under it included. */
const BAR_ROOM = 84;

/** The close-up waits this long to know the figure, which may reach past its square; then it takes the square alone. */
const KNOWN_WITHIN_MS = 250;

/**
 * Zooms to the square and its figure, `outline`, as it is taken up, where they are small; `doneTouching` goes back. What
 * is shown is the box around both, `square`; as the figure changes it is not zoomed to again.
 */
function useCloseUp(square: React.RefObject<HTMLElement | null>, crop: Crop, outline: string | null): Rect {
  const { stage } = useBookView();
  const mover = useSpreadMover();
  const [waited, setWaited] = useState(false);
  const [whole, setWhole] = useState<Rect | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), KNOWN_WITHIN_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (whole === null && (outline !== null || waited)) {
    const bounds = outline && outlineBounds(outline);
    setWhole(bounds ? unionRect(crop.rect, bounds) : crop.rect);
  }
  useLayoutEffect(() => {
    const box = square.current?.getBoundingClientRect();
    const view = square.current?.closest('.asi-book-spread')?.getBoundingClientRect();
    if (!whole || !box || !view || box.width === 0) return;
    const share = Math.max(box.height / Math.max(1, view.height - BAR_ROOM), box.width / view.width);
    // Taken up from another square of the page, zoomed in on: it may be out of view, and the way back stays the first.
    const hidden = box.top < view.top || box.bottom > view.bottom || box.left < view.left || box.right > view.right;
    if (share >= SMALL && !hidden) return;
    const back = mover()?.showBox(box, FILLS / share, BAR_ROOM) ?? null;
    stage.zoomBack ??= back;
  }, [whole, square, mover, stage]);
  return whole ?? crop.rect;
}

function TouchUpSheet({ crop, page }: { readonly crop: Crop; readonly page: PageSize }): React.JSX.Element {
  const { stage } = useBookView();
  const edit = useTouchUp();
  const layer = useRef<HTMLDivElement>(null);
  const square = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const drawing = useRef<number | null>(null);
  const sheet = useFigureSheet(crop, page);
  const keep = useCutStage(adds);
  const brush = useCutStage((state) => state.brush.size);
  const fingers = useTwoFingers();
  const outline = useFigureOutline(crop, true);
  // The outline as it was stays until the new one is traced.
  const traced = useRef<string | null>(null);
  const none = useFigureOutcome(crop) === 'none';
  traced.current = none ? null : outline ?? traced.current;
  const whole = useCloseUp(square, crop, outline);

  useEffect(() => {
    const element = layer.current;
    if (!element) return undefined;
    element.focus({ preventScroll: true });
    // The wheel turns no page away under the brush; a zoomed spread it pans, and with Ctrl or Cmd it zooms.
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey || element.closest('[data-pannable]')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const follow = (event: React.PointerEvent): void => {
    const bounds = layer.current?.getBoundingClientRect();
    if (!bounds || !ring.current) return;
    ring.current.style.setProperty('--asi-brush-x', `${event.clientX - bounds.left}px`);
    ring.current.style.setProperty('--asi-brush-y', `${event.clientY - bounds.top}px`);
    ring.current.dataset.shown = '';
    if (stage.getState().swapped !== event.altKey) stage.setState({ swapped: event.altKey });
  };
  const pointsOf = (event: React.PointerEvent): number[] => {
    const bounds = layer.current?.getBoundingClientRect();
    if (!bounds) return [];
    const native = event.nativeEvent;
    const moves = event.type === 'pointermove' && typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    return (moves.length > 0 ? moves : [native]).flatMap((each) => {
      const at = pointIn({ x: each.clientX, y: each.clientY }, bounds, page);
      return [at.x, at.y];
    });
  };
  const hide = (): void => {
    if (ring.current) delete ring.current.dataset.shown;
  };
  const drop = (): void => {
    drawing.current = null;
    sheet.drop();
  };
  return (
    <div
      ref={layer}
      className="asi-cut-touch"
      tabIndex={-1}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (fingers.down(event)) {
          drop();
          hide();
          return;
        }
        if (event.button !== 0 || drawing.current !== null) return;
        event.preventDefault();
        layer.current?.focus({ preventScroll: true });
        layer.current?.setPointerCapture(event.pointerId);
        follow(event);
        drawing.current = event.pointerId;
        const across = (layer.current?.getBoundingClientRect().width ?? page.width) / page.width;
        sheet.begin(adds(stage.getState()), stage.getState().brush.size / 2 / across, pointsOf(event));
      }}
      onPointerMove={(event) => {
        event.stopPropagation();
        if (fingers.move(event)) return;
        follow(event);
        if (drawing.current === event.pointerId) sheet.go(pointsOf(event));
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
        if (event.pointerType === 'touch') hide();
        if (fingers.up(event) || drawing.current !== event.pointerId) return;
        drawing.current = null;
        const mark = sheet.end();
        if (mark) edit({ type: 'stroke', mark });
      }}
      onPointerCancel={(event) => {
        fingers.up(event);
        if (drawing.current === event.pointerId) drop();
      }}
      onPointerLeave={() => {
        if (drawing.current === null) hide();
      }}
    >
      <div ref={square} className="asi-cut-touch__square" style={placed(whole, page)} aria-hidden="true" />
      <canvas ref={sheet.canvas} className="asi-cut-touch__figure" style={placed(sheet.area, page)} aria-hidden="true" />
      <canvas ref={sheet.ghost} className="asi-cut-touch__figure asi-cut-touch__ghost" style={placed(sheet.area, page)} aria-hidden="true" />
      {traced.current && <OutlineLines outline={traced.current} page={page} settled={outline !== null} />}
      <div ref={ring} className="asi-cut-brush" data-adds={keep || undefined} style={{ '--asi-brush': `${brush}px` } as React.CSSProperties} aria-hidden="true" />
    </div>
  );
}

/**
 * Touching a figure up over the page itself: the pages dimmed but for the figure, and a round brush that adds to it or
 * erases. A stroke shows as it is drawn and is kept once let go; a second finger takes it back and pans and zooms.
 */
function TouchUp({ owner, page, size }: { readonly owner: CutOwner; readonly page: number; readonly size: PageSize }): React.JSX.Element | null {
  const crop = cropOf(useDraft(), owner);
  return crop?.page === page ? <TouchUpSheet key={ownerName(owner)} crop={crop} page={size} /> : null;
}

/** What cutting figures out lays over a page: the dim, and the brush while a square of it is touched up. */
export function CutLayer({ page, size }: { readonly page: number; readonly size: PageSize }): React.JSX.Element {
  const touching = useCutStage((state) => state.touching);
  const lit = useCutStage((state) => state.lit.length > 0);
  return (
    <>
      <div className="asi-cut-dim" data-active={touching !== null || lit || undefined} data-touching={touching !== null || undefined} aria-hidden="true" />
      <TakenRings page={page} size={size} />
      <FigureMorph page={page} size={size} />
      {touching && <TouchUp owner={touching} page={page} size={size} />}
    </>
  );
}
