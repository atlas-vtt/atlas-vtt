import { useEffect } from 'react';
import type { CutChoice } from '../../cutOut/cutChoice';
import { figureArea } from '../../cutOut/work/squarePlace';
import { containsRect, rectArea, rectCentre, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import { pagePictures } from '../../read/pagePictures';
import type { Crop } from '../../scanJob/book/bookDraft';
import { useBookSession, usePageCount } from '../panel/PanelContext';
import { shownPages } from '../read/pageView';
import type { PageSize } from '../read/placed';
import { useRenderRevision } from '../read/useScanRender';
import { useBookView } from '../scan/book/BookContext';
import type { StandingFigure } from './cutStage';
import { useCutStage } from './useCut';

/** The pages have rested this long before their figures are looked at: whoever leafs through a book asks for none. */
const RESTED_MS = 450;
/** The figures of a page looked at, the largest first: a page of forty small ones is a table of them. */
const MOST = 8;
/** Between two of them the page's worker is free for whatever the user asks. */
const BREATH_MS = 40;

/** The square around the whole of a picture, for one whose token shows only a part of it. */
function wholeSquare(rect: Rect, page: PageSize): Rect {
  const side = Math.min(Math.max(rectWidth(rect), rectHeight(rect)), page.width, page.height);
  const [x, y] = rectCentre(rect);
  const kept = (at: number, room: number): number => Math.min(Math.max(0, at - side / 2), room - side);
  const [left, top] = [kept(x, page.width), kept(y, page.height)];
  return [left, top, left + side, top + side];
}

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener('abort', () => {
    window.clearTimeout(timer);
    reject(new DOMException('Aborted', 'AbortError'));
  }, { once: true });
});

/**
 * Learns, while nothing else is asked for, which figures stand by themselves on the pages in view, their outlines and
 * the squares a click on them takes: each shows its outline the moment it is pointed at, and a click on it waits for
 * nothing. Only once a mouse or pen has moved over the pages, and only while squares can be drawn (`drawing`).
 */
export function useStandingFigures(drawing: boolean): void {
  const { figures, frames, document } = useBookSession();
  const { stage, viewer } = useBookView();
  const on = useCutStage((state) => state.pointing) && drawing;
  const revision = useRenderRevision(document);
  // Other layers of the PDF show: what stands on its pages is learned anew.
  useEffect(() => () => {
    stage.learned.clear();
    stage.setState({ standing: new Map() });
  }, [stage, revision]);
  const pages = shownPages(viewer, usePageCount()).join(',');
  useEffect(() => {
    if (!on || !figures || !frames || !document.imageDraws) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const learn = async (page: number): Promise<void> => {
      const size = document.pageSize(page);
      const draws = await document.imageDraws?.(page) ?? [];
      // A scene in a frame is no figure by itself, and looking for one in it would keep the user waiting: a click does.
      const alone = pagePictures(draws, size).pictures.filter((picture) => picture.draws.some((at) => draws[at]?.masked));
      const largest = alone.sort((a, b) => rectArea(b.rect) - rectArea(a.rect)).slice(0, MOST);
      const known: StandingFigure[] = [];
      for (const { rect: picture } of largest) {
        await pause(BREATH_MS, signal);
        const [x, y] = rectCentre(picture);
        const cut: CutChoice = { at: { x, y, told: true } };
        const rect = await frames.frameAt(page, { x, y }, signal, { told: true });
        if (!rect) continue;
        // The figure a click cuts, where it holds the whole of the picture: it is there already then.
        const whole = containsRect(figureArea(rect, size), picture, 1) ? rect : wholeSquare(picture, size);
        const crop: Crop = { page, rect: whole, cut };
        const outline = await figures.use(crop, (figure) => figure?.outline() ?? '', signal);
        if (signal.aborted) return;
        if (outline === '') continue;
        known.push({ rect, outline, cut });
        stage.setState(({ standing }) => ({ standing: new Map(standing).set(page, [...known]) }));
      }
      stage.learned.add(page);
    };
    const run = async (): Promise<void> => {
      await pause(RESTED_MS, signal);
      for (const page of pages.split(',').map(Number)) if (!stage.learned.has(page)) await learn(page);
    };
    run().catch((error: unknown) => {
      if (!signal.aborted) console.warn('[Atlas Books] The figures of a page could not be told', error);
    });
    return () => controller.abort();
  }, [on, pages, figures, frames, document, stage, revision]);
}
