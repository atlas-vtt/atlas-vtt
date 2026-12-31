import type React from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { figureArea } from '../../cutOut/work/squarePlace';
import { cutWith, type CutMark } from '../../cutOut/cutChoice';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from '../read/placed';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { keepGhost, litPage, paintFigure, paintStroke, sheetOn, shownOn, strokesSince, type Sheet } from './brushPaint';
import { keptStroke } from './strokePoints';

const NO_MARKS: readonly CutMark[] = [];

export interface FigureSheet {
  readonly canvas: React.RefObject<HTMLCanvasElement | null>;
  /** Over the figure: what of it goes, seen through and then gone. */
  readonly ghost: React.RefObject<HTMLCanvasElement | null>;
  readonly area: Rect;
  /** Begins a stroke at a point of the page. */
  readonly begin: (keep: boolean, radius: number, point: readonly number[]) => void;
  /** Goes on with it through `points`, x and y pairs. */
  readonly go: (points: readonly number[]) => void;
  /** The stroke as it is kept; `null` where none was begun. */
  readonly end: () => CutMark | null;
  /** Takes the stroke under way back. */
  readonly drop: () => void;
}

/** How much of what was erased is still seen while the stroke is drawn. */
const ERASED = 0.28;
/** What was erased goes, and a figure cut anew comes, over this long. */
const FADE_MS = 200;

/**
 * The figure of `crop` painted over its dimmed page: the figure as it was cut last, over it the strokes made since,
 * each until the figure cut with it takes their place, so nothing waits for the cut and nothing jumps when it comes: what
 * goes fades.
 */
export function useFigureSheet(crop: Crop, { width, height }: PageSize): FigureSheet {
  const { figures } = useBookSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<Sheet | null>(null);
  const lit = useRef<CanvasPattern | null>(null);
  const live = useRef<{ keep: boolean; radius: number; points: number[] } | null>(null);
  const ghost = useRef<HTMLCanvasElement>(null);
  const ghostSheet = useRef<Sheet | null>(null);
  /** What the figure showed where the stroke under way erases. */
  const erased = useRef<CanvasPattern | null>(null);
  /** The strokes the figure painted was cut with. */
  const shown = useRef<readonly CutMark[]>(NO_MARKS);
  const marks = useRef<readonly CutMark[]>(NO_MARKS);
  marks.current = crop.cut?.marks ?? NO_MARKS;
  const place = useRef(crop.cut?.at);
  place.current = crop.cut?.at;
  const { page, rect } = crop;
  // A page may hand its size over as a new object at each render.
  const size = useMemo(() => ({ width, height }), [width, height]);
  const area = useMemo(() => figureArea(rect, size), [rect, size]);

  const light = useCallback((): void => {
    const source = canvas.current?.closest('.asi-book-page')?.querySelector<HTMLCanvasElement>('.asi-book-page__canvas');
    if (sheet.current && source) lit.current = litPage(source, size, sheet.current);
  }, [size]);
  const paint = useCallback((figure: CanvasImageSource | null): void => {
    if (!sheet.current) return;
    paintFigure(sheet.current, figure);
    for (const mark of strokesSince(shown.current, marks.current)) paintStroke(sheet.current, mark, lit.current);
    if (live.current) paintStroke(sheet.current, live.current, lit.current);
  }, []);
  /** The ghost fades from `from` to nothing. */
  const fade = useCallback((from: number): void => {
    const element = ghost.current;
    if (!element || typeof element.animate !== 'function') return;
    for (const each of element.getAnimations()) each.cancel();
    element.animate([{ opacity: from }, { opacity: 0 }], { duration: reducedMotionIn(element) ? 0 : FADE_MS, easing: 'ease-out', fill: 'forwards' });
  }, []);
  const load = useCallback((of: Crop, signal: AbortSignal): void => {
    figures?.use(of, (figure) => {
      // While a stroke is drawn the figure changes under it at once: the ghost is the stroke's.
      if (sheet.current && ghostSheet.current && ghost.current && !live.current) {
        keepGhost(ghostSheet.current, sheet.current, Number(ghost.current.win.getComputedStyle(ghost.current).opacity));
        fade(1);
      }
      shown.current = of.cut?.marks ?? NO_MARKS;
      paint(figure?.bitmap ?? null);
    }, signal).catch((error: unknown) => {
      if (!signal.aborted) console.error('[Atlas Books] A figure could not be cut out', error);
    });
  }, [figures, paint, fade]);

  // Before the figure is asked for, which may be there at once.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    sheet.current = sheetOn(element, area);
    ghostSheet.current = ghost.current && sheetOn(ghost.current, area);
    const over = ghost.current;
    light();
    return () => {
      sheet.current = null;
      ghostSheet.current = null;
      erased.current = null;
      if (over) over.width = 0;
      lit.current = null;
      // An empty canvas holds no pixels.
      element.width = 0;
    };
  }, [area, page, light]);
  useEffect(() => {
    const controller = new AbortController();
    load(crop, controller.signal);
    return () => controller.abort();
    // `area`: a sheet laid out anew is empty.
  }, [crop, area, load]);

  /** Paints the stroke under way from its point numbered `from` on. */
  const draw = useCallback((from: number): void => {
    const stroke = live.current;
    if (!stroke || !sheet.current) return;
    paintStroke(sheet.current, stroke, lit.current, from);
    if (!stroke.keep && ghostSheet.current) paintStroke(ghostSheet.current, { ...stroke, keep: true }, erased.current, from);
  }, []);

  return useMemo((): FigureSheet => ({
    canvas,
    ghost,
    area,
    begin: (keep, radius, point) => {
      // The page is drawn sharper once a zoom has settled.
      light();
      live.current = { keep, radius, points: [...point] };
      if (!keep && sheet.current && ghostSheet.current && ghost.current) {
        erased.current = shownOn(sheet.current);
        for (const each of ghost.current.getAnimations?.() ?? []) each.cancel();
        paintFigure(ghostSheet.current, null);
        ghost.current.style.setProperty('--asi-cut-ghost', String(ERASED));
      }
      draw(0);
    },
    go: (points) => {
      const stroke = live.current;
      if (!stroke || points.length === 0) return;
      const from = stroke.points.length / 2;
      stroke.points.push(...points);
      draw(from);
    },
    end: () => {
      const stroke = live.current;
      live.current = null;
      if (stroke && !stroke.keep) fade(ERASED);
      ghost.current?.style.setProperty('--asi-cut-ghost', '0');
      return stroke && keptStroke(stroke);
    },
    drop: () => {
      if (!live.current) return;
      live.current = null;
      ghost.current?.style.setProperty('--asi-cut-ghost', '0');
      load({ page, rect, cut: cutWith(place.current, marks.current) }, new AbortController().signal);
    },
  }), [area, light, load, draw, fade, page, rect]);
}
