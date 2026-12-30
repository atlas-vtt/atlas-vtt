import type React from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { figureArea } from '../../cutOut/work/squarePlace';
import type { CutMark } from '../../cutOut/cutChoice';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from '../read/placed';
import { litPage, paintFigure, paintStroke, sheetOn, strokesSince, type Sheet } from './brushPaint';
import { keptStroke } from './strokePoints';

const NO_MARKS: readonly CutMark[] = [];

export interface FigureSheet {
  readonly canvas: React.RefObject<HTMLCanvasElement | null>;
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

/**
 * The figure of `crop` painted over its dimmed page: the figure as it was cut last, over it the strokes made since,
 * each until the figure cut with it takes their place, so nothing waits for the cut and nothing jumps when it comes.
 */
export function useFigureSheet(crop: Crop, { width, height }: PageSize): FigureSheet {
  const { figures } = useBookSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<Sheet | null>(null);
  const lit = useRef<CanvasPattern | null>(null);
  const live = useRef<{ keep: boolean; radius: number; points: number[] } | null>(null);
  /** The strokes the figure painted was cut with. */
  const shown = useRef<readonly CutMark[]>(NO_MARKS);
  const marks = useRef<readonly CutMark[]>(NO_MARKS);
  marks.current = crop.cut?.marks ?? NO_MARKS;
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
  const load = useCallback((of: Crop, signal: AbortSignal): void => {
    figures?.use(of, (figure) => {
      shown.current = of.cut?.marks ?? NO_MARKS;
      paint(figure?.bitmap ?? null);
    }, signal).catch((error: unknown) => {
      if (!signal.aborted) console.error('[Atlas Books] A figure could not be cut out', error);
    });
  }, [figures, paint]);

  // Before the figure is asked for, which may be there at once.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    sheet.current = sheetOn(element, area);
    light();
    return () => {
      sheet.current = null;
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

  return useMemo((): FigureSheet => ({
    canvas,
    area,
    begin: (keep, radius, point) => {
      // The page is drawn sharper once a zoom has settled.
      light();
      live.current = { keep, radius, points: [...point] };
      if (sheet.current) paintStroke(sheet.current, live.current, lit.current);
    },
    go: (points) => {
      const stroke = live.current;
      if (!stroke || points.length === 0) return;
      const from = stroke.points.length / 2;
      stroke.points.push(...points);
      if (sheet.current) paintStroke(sheet.current, stroke, lit.current, from);
    },
    end: () => {
      const stroke = live.current;
      live.current = null;
      return stroke && keptStroke(stroke);
    },
    drop: () => {
      if (!live.current) return;
      live.current = null;
      load({ page, rect, cut: marks.current.length > 0 ? { marks: marks.current } : {} }, new AbortController().signal);
    },
  }), [area, light, load, page, rect]);
}
