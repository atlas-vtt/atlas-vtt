import React, { useRef } from 'react';
import { sameRect, type Rect } from '../../geometry/rect';
import { CORNERS, editBox, type BoxGrip, type BoxShape } from '../../read/boxEdit';
import { pointIn, type PagePoint } from '../../read/spreads';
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
  readonly children?: React.ReactNode;
}

/**
 * A box on a page: a drag on it moves it, a drag on a corner resizes it, shown as it goes and handed on once let go.
 * A press on it starts no new box and no pan.
 */
export function BoxFrame({ rect, size, shape, held, className, name, hovered, onHover, onHold, onMove, onLetGo, onCancel, children }: BoxFrameProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const shown = held ? editBox(rect, held.grip, held.from, held.to, size, shape) : rect;
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = frame.current?.parentElement?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const hold = (grip: BoxGrip) => (event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    frame.current?.setPointerCapture(event.pointerId);
    onHold(grip, pointAt(event));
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
        if (!held) return;
        event.stopPropagation();
        onMove(pointAt(event));
      }}
      onPointerUp={(event) => {
        if (!held) return;
        event.stopPropagation();
        const next = editBox(rect, held.grip, held.from, pointAt(event), size, shape);
        onLetGo(sameRect(next, rect) ? null : next);
      }}
      onPointerCancel={() => {
        if (held) onCancel();
      }}
    >
      {children}
      {CORNERS.map((corner) => <span key={corner} className="asi-book-square__grip" data-corner={corner} aria-hidden="true" onPointerDown={hold(corner)} />)}
    </div>
  );
}
