import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { clamp } from '../utils/math';
import type { Reach } from './overReach';

/** How close the token is looked at while its overflow area is set, and where: moved in pixels from the middle of its well. */
export interface EraserView {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

/** From the token's middle to the edge of its well, in token diameters: the token is 58 % of the well (`--over` in `_card.scss`, `.atlas-adjust-over__token`). */
const WELL_REACH = 0.5 / 0.58;
/** The room left round art that reaches past the well. */
const MARGIN = 1.04;

/** The zoom at which all that reaches `reach` lies in the well: 1 where it does anyway. */
export const fitZoom = ({ x, y }: Reach): number => Math.min(1, WELL_REACH / (Math.max(x, y) * MARGIN || WELL_REACH));
export const MAX_ERASER_ZOOM = 8;
const WHEEL_ZOOM_SENSITIVITY = 0.0025;
/** A trackpad's pinch comes as small wheel steps with Ctrl held. */
const PINCH_ZOOM_SENSITIVITY = 0.01;
const LINE_PX = 16;

export interface WellPoint {
  readonly x: number;
  readonly y: number;
}

interface Well {
  readonly width: number;
  readonly height: number;
}

/** `view` within its bounds: any of the art can be brought into the well, and nothing further out. */
function bounded({ zoom, x, y }: EraserView, well: Well, reach: Reach): EraserView {
  const inner = clamp(zoom, fitZoom(reach), MAX_ERASER_ZOOM);
  const room = (far: number, side: number): number => Math.max(0, ((Math.max(WELL_REACH, far * MARGIN) / WELL_REACH) * inner - 1) * side) / 2;
  const [roomX, roomY] = [room(reach.x, well.width), room(reach.y, well.height)];
  return { zoom: inner, x: clamp(x, -roomX, roomX), y: clamp(y, -roomY, roomY) };
}

/** `view` zoomed by `factor` while what lies at `from` comes to lie at `to`, both from the well's middle. */
export function zoomedView(view: EraserView, factor: number, from: WellPoint, to: WellPoint, well: Well, reach: Reach): EraserView {
  const zoom = clamp(view.zoom * factor, fitZoom(reach), MAX_ERASER_ZOOM);
  const by = zoom / view.zoom;
  return bounded({ zoom, x: to.x - (from.x - view.x) * by, y: to.y - (from.y - view.y) * by }, well, reach);
}

export interface EraserViewer {
  readonly view: EraserView;
  /** The zoom at which all there is to erase is seen, which `reset` goes back to. */
  readonly whole: number;
  readonly reset: () => void;
  /** Zooms by `factor` and moves, as two fingers or a drag do; the points are the pointer's on the screen. */
  readonly move: (factor: number, from: { clientX: number; clientY: number }, to: { clientX: number; clientY: number }) => void;
}

/** The well an eraser works in: a creator card's, or the stage of the ring panel. */
const WELL = '.atlas-token-card__art, .atlas-adjust-over__stage';

/**
 * How the token is seen in its well while its overflow area is set: at first all that reaches `reach`, so nothing of it is
 * left out of sight. With the eraser on (`erasing`) the wheel looks closer at the pointer. The well shows it (`over-arc.scss`).
 */
export function useEraserView(on: RefObject<HTMLElement | null>, erasing: boolean, reach: Reach): EraserViewer {
  // Null while all of it is seen, which follows the art as it is moved and sized.
  const [closer, setCloser] = useState<EraserView | null>(null);
  const whole = fitZoom(reach);
  const view = useMemo((): EraserView => closer ?? { zoom: whole, x: 0, y: 0 }, [closer, whole]);
  const latest = useRef({ view, reach });
  useLayoutEffect(() => { latest.current = { view, reach }; }, [view, reach]);

  const move = useCallback<EraserViewer['move']>((factor, from, to) => {
    const well = on.current?.closest(WELL)?.getBoundingClientRect();
    if (!well?.width) return;
    const inWell = ({ clientX, clientY }: { clientX: number; clientY: number }): WellPoint => ({ x: clientX - well.left - well.width / 2, y: clientY - well.top - well.height / 2 });
    // Several moves may come before the next is drawn.
    const next = zoomedView(latest.current.view, factor, inWell(from), inWell(to), well, latest.current.reach);
    latest.current = { ...latest.current, view: next };
    setCloser(next);
  }, [on]);
  const reset = useCallback((): void => setCloser(null), []);

  useEffect(() => {
    const well = erasing ? on.current?.closest<HTMLElement>(WELL) : null;
    if (!well) return undefined;
    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const steps = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : 1);
      move(Math.exp(-steps * (event.ctrlKey ? PINCH_ZOOM_SENSITIVITY : WHEEL_ZOOM_SENSITIVITY)), event, event);
    };
    well.addEventListener('wheel', wheel, { passive: false });
    return () => {
      well.removeEventListener('wheel', wheel);
      reset();
    };
  }, [on, erasing, move, reset]);

  useLayoutEffect(() => {
    const well = on.current?.closest<HTMLElement>(WELL);
    if (!well) return undefined;
    well.style.setProperty('--atlas-eraser-view', `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`);
    well.style.setProperty('--atlas-eraser-unit', `${1 / view.zoom}`);
    return () => {
      well.style.removeProperty('--atlas-eraser-view');
      well.style.removeProperty('--atlas-eraser-unit');
    };
  }, [on, view]);

  return { view, whole, reset, move };
}
