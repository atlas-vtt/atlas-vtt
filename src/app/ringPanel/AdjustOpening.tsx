import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../packages/components/primitives/button';
import type { LibraryRing } from '../services/rings/RingLibrary';
import type { RingOpening } from '../tokenLooks/lookTypes';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import { t } from '../i18n';

interface AdjustOpeningProps {
  ring: LibraryRing;
  /** The token's art's address, shown in the opening; null for none. */
  art: string | null;
  /** The new opening, or null where nothing is to change. */
  onDone: (change: { opening: RingOpening } | null) => void;
}

/** The smallest opening the circle can be made, in the picture's half widths. */
const MIN_RADIUS = 0.08;

const round = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * "Adjust opening…": the ring's picture with a circle over its opening, the token's art inside it.
 * Drag the circle to move it, its handle (or the wheel) to resize it.
 */
export function AdjustOpening({ ring, art, onDone }: AdjustOpeningProps): React.JSX.Element {
  const [opening, setOpening] = useState<RingOpening>(ring.ring.opening);
  const stage = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLSpanElement>(null);
  // It takes the place of the tile it was asked for, and with it the keys.
  useEffect(() => handle.current?.focus({ preventScroll: true }), []);
  const aspect = ring.ring.aspect ?? 1;
  const picture = portraitPictureUrl(ring.shown.picture);
  const cx = 50 + opening.x * 50;
  const cy = (50 + (opening.y * 50) / aspect);
  const width = opening.radius * 100;

  const drag = (event: React.PointerEvent, mode: 'move' | 'resize'): void => {
    if (event.button !== 0 || !stage.current) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const half = stage.current.getBoundingClientRect().width / 2;
    const start = { x: event.clientX, y: event.clientY, opening };
    const move = (next: PointerEvent): void => {
      const dx = (next.clientX - start.x) / half;
      const dy = (next.clientY - start.y) / half;
      setOpening(mode === 'move'
        ? { ...start.opening, x: round(start.opening.x + dx), y: round(start.opening.y + dy) }
        : { ...start.opening, radius: round(Math.max(MIN_RADIUS, start.opening.radius + dx)) });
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

  const circle: React.CSSProperties = { left: `${cx - width / 2}%`, top: `${cy - (width / 2) / aspect}%`, width: `${width}%`, height: `${width / aspect}%` };

  return (
    <div
      className="atlas-adjust-opening"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onDone(null);
      }}
    >
      <div className="atlas-adjust-opening__title">{t('ringPanel.adjustOpeningOf', { name: ring.ring.name })}</div>
      <div
        ref={stage}
        className="atlas-adjust-opening__stage"
        style={{ aspectRatio: `1 / ${aspect}` }}
        onWheel={(event) => setOpening((current) => ({ ...current, radius: round(Math.max(MIN_RADIUS, current.radius * Math.exp(-event.deltaY * 0.001))) }))}
      >
        {art && <div className="atlas-adjust-opening__art" style={circle}><img src={art} alt="" draggable={false} /></div>}
        {picture && <img className="atlas-adjust-opening__ring" src={picture} alt="" draggable={false} />}
        <div className="atlas-adjust-opening__circle" style={circle} onPointerDown={(event) => drag(event, 'move')}>
          <span
            ref={handle}
            className="atlas-adjust-opening__handle"
            role="slider"
            aria-label={t('ringPanel.openingSize')}
            aria-valuenow={Math.round(opening.radius * 100)}
            tabIndex={0}
            onPointerDown={(event) => drag(event, 'resize')}
            onKeyDown={(event) => {
              const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.01 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.01 : 0;
              if (!step) return;
              event.preventDefault();
              setOpening((current) => ({ ...current, radius: round(Math.max(MIN_RADIUS, current.radius + step)) }));
            }}
          />
        </div>
      </div>
      <div className="atlas-adjust-opening__actions">
        <Button variant="outline" size="sm" onClick={() => onDone(null)}>{t('common.cancel')}</Button>
        <Button variant="default" size="sm" onClick={() => onDone({ opening })}>{t('common.save')}</Button>
      </div>
    </div>
  );
}
