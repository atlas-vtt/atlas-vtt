import React, { useRef } from 'react';
import { ARC_WIDTH, isFullTurn, overArc, toward, turned, type OverArc } from '../tokenLooks/overArc';
import { t } from '../i18n';
import './over-arc.scss';

interface OverArcHandlesProps {
  arc: OverArc;
  /** A drag of a handle, or a press of a key on it, begins. */
  onBegin: () => void;
  /** At every step of a drag or a key. */
  onChange: (arc: OverArc) => void;
}

type Handle = 'start' | 'turn' | 'end';

/** How far from the centre the handles run, in token diameters: just outside a ring as wide as the token. */
const RADIUS = 0.53;
const KEY_STEP = 5;

/** The arc with one handle moved by `delta` degrees: its ends move alone, the other stays; the middle turns all of it. */
export function movedArc(arc: OverArc, handle: Handle, delta: number): OverArc {
  const { at, width } = arc;
  if (handle === 'turn') return { ...arc, ...overArc(at + delta, width) };
  const sign = handle === 'end' ? 1 : -1;
  const next = overArc(at, width + sign * delta).width;
  return { ...arc, ...overArc(at + (sign * (next - width)) / 2, next) };
}

/** The arc after one press of a key: from the widest with ends on to the full turn and back, which a step alone falls short of. */
export function steppedArc(arc: OverArc, handle: Handle, step: number): OverArc {
  const wider = handle === 'end' ? step : -step;
  const crosses = handle !== 'turn' && (isFullTurn(arc) ? wider < 0 : arc.width === ARC_WIDTH.max && wider > 0);
  return movedArc(arc, handle, crosses ? Math.sign(step) * (ARC_WIDTH.full - ARC_WIDTH.max) : step);
}

/** The shortest way from one direction to another, in degrees. */
const between = (from: number, to: number): number => turned(to - from + 180) - 180;

const point = (degrees: number): { x: number; y: number } => {
  const [x, y] = toward(degrees);
  return { x: x * RADIUS * 100, y: y * RADIUS * 100 };
};

/**
 * Where a token's art comes over its ring, as an arc around the ring to take hold of: a handle at each end widens it,
 * the one in its middle turns it. Drawn together, the ends close the arc all the way round. Lies over the token's own square (its parent's box).
 */
export function OverArcHandles({ arc, onBegin, onChange }: OverArcHandlesProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const full = isFullTurn(arc);
  // Of a full turn the ends meet: their handles stand beside each other there, each still to be taken back.
  const half = Math.min(arc.width, ARC_WIDTH.max) / 2;
  const ends: Record<Handle, number> = { start: arc.at - half, turn: arc.at, end: arc.at + half };
  const names: Record<Handle, string> = { start: t('ringPanel.arcStart'), turn: t('ringPanel.arcTurn'), end: t('ringPanel.arcEnd') };
  const [from, to] = [point(ends.start), point(ends.end)];

  const drag = (event: React.PointerEvent<HTMLElement>, handle: Handle): void => {
    if (event.button !== 0 || !root.current) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.focus({ preventScroll: true });
    target.setPointerCapture(event.pointerId);
    const box = root.current.getBoundingClientRect();
    const directionOf = (at: PointerEvent | React.PointerEvent): number =>
      (Math.atan2(at.clientX - box.left - box.width / 2, box.top + box.height / 2 - at.clientY) * 180) / Math.PI;
    // The way gone so far, step by step: past half a turn the direction alone no longer says which way it went.
    let last = directionOf(event);
    let gone = 0;
    onBegin();
    const move = (next: PointerEvent): void => {
      const direction = directionOf(next);
      gone += between(last, direction);
      last = direction;
      onChange(movedArc(arc, handle, gone));
    };
    const up = (): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  return (
    <div ref={root} className="atlas-over-arc">
      <svg className="atlas-over-arc__line" viewBox="-50 -50 100 100" aria-hidden>
        {full ? <circle r={RADIUS * 100} /> : <path d={`M ${from.x} ${from.y} A ${RADIUS * 100} ${RADIUS * 100} 0 ${arc.width > 180 ? 1 : 0} 1 ${to.x} ${to.y}`} />}
      </svg>
      {(['start', 'turn', 'end'] as const).map((handle) => {
        const { x, y } = point(ends[handle]);
        return (
          <span
            key={handle}
            className={`atlas-over-arc__handle atlas-over-arc__handle--${handle}`}
            style={{ left: `${50 + x}%`, top: `${50 + y}%` }}
            role="slider"
            tabIndex={0}
            aria-label={names[handle]}
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(turned(ends[handle]))}
            onPointerDown={(event) => drag(event, handle)}
            onDoubleClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? KEY_STEP : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -KEY_STEP : 0;
              if (!step) return;
              event.preventDefault();
              event.stopPropagation();
              onBegin();
              onChange(steppedArc(arc, handle, step));
            }}
          />
        );
      })}
    </div>
  );
}
