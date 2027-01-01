import React, { useEffect, useRef } from 'react';
import { sameRect, type Rect } from '../../geometry/rect';
import { CORNERS, editBox, type BoxGrip, type BoxShape } from '../../read/boxEdit';
import { pointIn, type PagePoint } from '../../read/spreads';
import { isDrag } from '../cut/usePagePress';
import { placed, type PageSize } from './placed';

/** A box held by its middle or a corner, from where the pointer took it to where it is now. */
export interface HeldBox {
  readonly grip: BoxGrip;
  readonly from: PagePoint;
  readonly to: PagePoint;
}

export interface BoxFrameProps {
  readonly rect: Rect;
  readonly size: PageSize;
  readonly shape: BoxShape;
  /** Where it is held now; `null` while it lies still. */
  readonly held: HeldBox | null;
  readonly className: string;
  /** What the box is of, for whoever looks for it on the page. */
  readonly name?: string;
  readonly hovered?: boolean;
  readonly onHover?: (inside: boolean) => void;
  readonly onHold: (grip: BoxGrip, at: PagePoint) => void;
  readonly onMove: (at: PagePoint) => void;
  /** Let go where it is: the box it is now, `null` where it did not change. */
  readonly onLetGo: (rect: Rect | null) => void;
  readonly onCancel: () => void;
  /** Pressed in its middle and let go there, a hand's tremble aside: it was not moved. */
  readonly onClick?: (at: PagePoint) => void;
  readonly children?: React.ReactNode;
}

/**
 * A box on a page: a drag on it moves it, a drag on a corner resizes it, shown as it goes and handed on once let go.
 * A press on it starts no new box and no pan, and one that hardly moves is a click (`usePagePress`).
 */

/** A press on the box: `held` once it moves or resizes it. */
interface Press {
  readonly grip: BoxGrip;
  readonly from: PagePoint;
  readonly x: number;
  readonly y: number;
  held: boolean;
}
export function BoxFrame({ rect, size, shape, held, className, name, hovered, onHover, onHold, onMove, onLetGo, onCancel, onClick, children }: BoxFrameProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const shown = held ? editBox(rect, held.grip, held.from, held.to, size, shape) : rect;
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = frame.current?.parentElement?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  // Known at once, though the view is drawn with it a moment later.
  const press = useRef<Press | null>(null);
  const shows = held !== null;
  useEffect(() => {
    // Held no more, as after Escape: letting go of the pointer changes nothing.
    if (!shows && press.current?.held) press.current = null;
  }, [shows]);
  const hold = (grip: BoxGrip) => (event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    frame.current?.setPointerCapture(event.pointerId);
    const from = pointAt(event);
    press.current = { grip, from, x: event.clientX, y: event.clientY, held: grip !== 'move' };
    if (grip !== 'move') onHold(grip, from);
  };
  return (
    <div
      ref={frame}
      className={`asi-book-square ${className}`}
      style={placed(shown, size)}
      data-square
      data-square-of={name}
      data-hovered={hovered || undefined}
      data-editing={held ? true : undefined}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
      onPointerDown={hold('move')}
      onPointerMove={(event) => {
        const now = press.current;
        if (!now) return;
        event.stopPropagation();
        if (!now.held) {
          if (!isDrag(event, now)) return;
          now.held = true;
          onHold(now.grip, now.from);
        }
        onMove(pointAt(event));
      }}
      onPointerUp={(event) => {
        const now = press.current;
        press.current = null;
        if (!now) return;
        event.stopPropagation();
        if (!now.held) {
          onClick?.(now.from);
          return;
        }
        const next = editBox(rect, now.grip, now.from, pointAt(event), size, shape);
        onLetGo(sameRect(next, rect) ? null : next);
      }}
      onPointerCancel={() => {
        const now = press.current;
        press.current = null;
        if (now?.held) onCancel();
      }}
    >
      {children}
      {CORNERS.map((corner) => <span key={corner} className="asi-book-square__grip" data-corner={corner} aria-hidden="true" onPointerDown={hold(corner)} />)}
    </div>
  );
}
