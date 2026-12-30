import React, { useRef, useState, type RefObject } from 'react';
import { thinned } from '../annotations/penStroke';
import { ART_UNITS } from '../online/protocol/erasures';
import type { OverArc } from '../tokenLooks/overArc';
import type { ShownArt } from '../tokenLooks/shownLook';
import type { EraserViewer } from './useEraserView';

interface EraserSurfaceProps {
  token: RefObject<HTMLDivElement | null>;
  arc: OverArc;
  art: ShownArt;
  /** A stroke begins. */
  onBegin: () => void;
  onChange: (arc: OverArc) => void;
  /** The brush as it shows on the screen, in hundredths of the token as it shows unzoomed: zoomed in, it erases finer. */
  diameter: number;
  /** How many more numbers the strokes may hold. */
  room: number;
  viewer: EraserViewer;
}

interface Drag {
  id: number;
  before: OverArc;
  stroke: number[];
  left: number;
}

type Spot = Pick<PointerEvent, 'clientX' | 'clientY'>;

const middle = (a: Spot, b: Spot): Spot => ({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
const apart = (a: Spot, b: Spot): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

/** A stroke without the points its width does not need. */
function lean([radius = 0, ...values]: readonly number[]): number[] {
  const points = Array.from({ length: values.length / 2 }, (_, at) => ({ x: values[2 * at]!, y: values[2 * at + 1]! }));
  return [radius, ...thinned(points, radius / 10).flatMap(({ x, y }) => [x, y])];
}

/** Takes the eraser's strokes over the art. The right or middle button moves the zoomed art, two fingers move and zoom it. */
export function EraserSurface({ token, arc, art, onBegin, onChange, diameter, room, viewer }: EraserSurfaceProps): React.JSX.Element {
  const drag = useRef<Drag | null>(null);
  const pan = useRef<{ id: number; at: Spot } | null>(null);
  const fingers = useRef(new Map<number, Spot>());
  const [cursor, setCursor] = useState<{ left: string; top: string } | null>(null);
  const brush = diameter / viewer.view.zoom;

  const paint = (event: React.PointerEvent): void => {
    const box = token.current?.getBoundingClientRect();
    if (!box?.width) return;
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    setCursor({ left: `${100 * x}%`, top: `${100 * y}%` });
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const { before, stroke, left } = active;
    const u = Math.round(((x - 0.5 - art.x) * ART_UNITS) / art.scale);
    const v = Math.round(((y - 0.5 - art.y) * ART_UNITS) / art.scale);
    if (stroke.length + 2 > left || Math.max(Math.abs(u), Math.abs(v)) > ART_UNITS) return;
    // No closer than a pixel of the screen: a fine brush would fill the strokes' room with points nobody sees.
    const step = Math.max(stroke[0]! / 8, ART_UNITS / (art.scale * box.width));
    if (stroke.length > 1 && Math.hypot(u - stroke.at(-2)!, v - stroke.at(-1)!) < step) return;
    stroke.push(u, v);
    onChange({ ...before, erasures: [...(before.erasures ?? []), [...stroke]] });
  };

  const drop = (): void => {
    if (drag.current) onChange(drag.current.before);
    drag.current = null;
  };

  const start = (event: React.PointerEvent<HTMLDivElement>): void => {
    const touch = event.pointerType === 'touch';
    if (touch) fingers.current.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (drag.current && !touch) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button === 1 || event.button === 2) {
      pan.current = { id: event.pointerId, at: event };
      return;
    }
    // A second finger looks closer: what the first drew on its way down was no stroke.
    if (fingers.current.size > 1) return drop();
    if (event.button !== 0) return;
    // From here on the keys are the eraser's, not those of a name typed before.
    event.currentTarget.focus({ preventScroll: true });
    onBegin();
    drag.current = { id: event.pointerId, before: arc, stroke: [Math.max(1, Math.round((brush * ART_UNITS) / (200 * art.scale)))], left: room };
    paint(event);
  };

  const move = (event: React.PointerEvent): void => {
    const now = { clientX: event.clientX, clientY: event.clientY };
    const before = fingers.current.get(event.pointerId);
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    if (before) fingers.current.set(event.pointerId, now);
    if (before && other) {
      viewer.move(apart(now, other) / Math.max(1, apart(before, other)), middle(before, other), middle(now, other));
    } else if (pan.current?.id === event.pointerId) {
      viewer.move(1, pan.current.at, now);
      pan.current.at = now;
    } else paint(event);
  };

  const end = (event: React.PointerEvent): void => {
    fingers.current.delete(event.pointerId);
    if (pan.current?.id === event.pointerId) pan.current = null;
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    if (event.type === 'pointercancel') return drop();
    if (event.type === 'pointerup') paint(event);
    drag.current = null;
    if (active.stroke.length > 1) onChange({ ...active.before, erasures: [...(active.before.erasures ?? []), lean(active.stroke)] });
  };

  return (
 <>
      {/* Over the whole well, however small or far off the token in it is seen. */}
      <div className="atlas-eraser__surface" onDoubleClick={event => event.stopPropagation()} tabIndex={-1} onPointerDown={start} onPointerMove={move} onPointerUp={end}
        onLostPointerCapture={end} onPointerCancel={end} onPointerLeave={() => setCursor(null)}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} />
      <div ref={token} className="atlas-eraser">
        {cursor && <div className="atlas-eraser__brush" style={{ ...cursor, width: `${brush}%` }} />}
      </div>
    </>
  );
}
