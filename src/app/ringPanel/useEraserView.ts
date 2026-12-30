import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { clamp } from '../utils/math';

/** How far in the art is looked at while it is erased, and where: moved in pixels from the middle of its well. */
export interface EraserView {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export const WHOLE_VIEW: EraserView = { zoom: 1, x: 0, y: 0 };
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

/** `view` within its bounds: the well is never seen past its edge. */
function bounded({ zoom, x, y }: EraserView, well: Well): EraserView {
  const inner = clamp(zoom, 1, MAX_ERASER_ZOOM);
  const [roomX, roomY] = [((inner - 1) * well.width) / 2, ((inner - 1) * well.height) / 2];
  return { zoom: inner, x: clamp(x, -roomX, roomX), y: clamp(y, -roomY, roomY) };
}

/** `view` zoomed by `factor` while what lies at `from` comes to lie at `to`, both from the well's middle. */
export function zoomedView(view: EraserView, factor: number, from: WellPoint, to: WellPoint, well: Well): EraserView {
  const zoom = clamp(view.zoom * factor, 1, MAX_ERASER_ZOOM);
  const by = zoom / view.zoom;
  return bounded({ zoom, x: to.x - (from.x - view.x) * by, y: to.y - (from.y - view.y) * by }, well);
}

export interface EraserViewer {
  readonly view: EraserView;
  readonly reset: () => void;
  /** Zooms by `factor` and moves, as two fingers or a drag do; the points are the pointer's on the screen. */
  readonly move: (factor: number, from: { clientX: number; clientY: number }, to: { clientX: number; clientY: number }) => void;
}

/** The well an eraser works in: a creator card's, or the stage of the ring panel. */
const WELL = '.atlas-token-card__art, .atlas-adjust-over__stage';

/** The zoom of the art under the eraser while it is on (`erasing`), by the wheel at the pointer: all of the token at first, each time. The well shows it (`over-arc.scss`). */
export function useEraserView(on: RefObject<HTMLElement | null>, erasing: boolean): EraserViewer {
  const [view, setView] = useState(WHOLE_VIEW);
  const latest = useRef(view);

  const move = useCallback<EraserViewer['move']>((factor, from, to) => {
    const well = on.current?.closest(WELL)?.getBoundingClientRect();
    if (!well?.width) return;
    const inWell = ({ clientX, clientY }: { clientX: number; clientY: number }): WellPoint => ({ x: clientX - well.left - well.width / 2, y: clientY - well.top - well.height / 2 });
    latest.current = zoomedView(latest.current, factor, inWell(from), inWell(to), well);
    setView(latest.current);
  }, [on]);
  const reset = useCallback((): void => {
    latest.current = WHOLE_VIEW;
    setView(WHOLE_VIEW);
  }, []);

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
      well.style.removeProperty('--atlas-eraser-view');
      reset();
    };
  }, [on, erasing, move, reset]);

  useEffect(() => {
    if (erasing) on.current?.closest<HTMLElement>(WELL)?.style.setProperty('--atlas-eraser-view', `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`);
  }, [on, erasing, view]);

  return { view, reset, move };
}
