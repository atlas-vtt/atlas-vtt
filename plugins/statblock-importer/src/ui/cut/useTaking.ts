import { useCallback, useEffect, useRef } from 'react';
import { overlapArea, rectArea, type Rect } from '../../geometry/rect';
import type { PagePoint } from '../../read/spreads';
import { useBookSession } from '../panel/PanelContext';
import { useBookWork } from '../scan/useExtraction';
import { useBookView } from '../scan/book/BookContext';
import type { CutStage, Take } from './cutStage';
import { figureUnder } from './standingFigures';
import { SAME_PLACE, useRereading } from './useRereading';

/** A second click so soon after the first is the habit of a double click, and means no more than one. */
const DOUBLE_MS = 500;
/** How long the ring a click made is seen going, once it is answered. */
const RING_GOES_MS = 320;
/** How long the line over the pages says that nothing was found. */
const NOTHING_MS = 3200;

/** Two squares that share this much of their ground are around the same creature. */
const ALIKE = 0.6;

function alike(a: Rect, b: Rect): boolean {
  const shared = overlapArea(a, b);
  return shared / Math.max(1, rectArea(a) + rectArea(b) - shared) > ALIKE;
}

/** Once what is there now is on the screen: a click is answered before anything is made of it. */
const painted = (): Promise<void> => new Promise((resolve) => void window.requestAnimationFrame(() => window.setTimeout(resolve, 0)));

let keys = 0;

const change = (stage: CutStage, key: number, to: Partial<Take>): void => stage.setState(({ takes }) => ({ takes: takes.map((take) => (take.key === key ? { ...take, ...to } : take)) }));

/** A click on a page, for as long as its ring shows. */
interface Click {
  /** The square that was found is there now, or there is none. */
  readonly answered: (rect: Rect | null) => void;
  /** Nothing came of it, which the line over the pages says. */
  readonly told: (nothing: 'here' | 'other') => void;
}

function clickAt(stage: CutStage, page: number, at: PagePoint): Click {
  const key = ++keys;
  stage.setState(({ takes }) => ({ takes: [...takes, { key, page, at, rect: null, nothing: false }], nothing: null }));
  return {
    answered: (rect) => {
      change(stage, key, rect ? { rect } : { nothing: true });
      window.setTimeout(() => stage.setState(({ takes }) => ({ takes: takes.filter((take) => take.key !== key) })), RING_GOES_MS);
    },
    told: (nothing) => {
      stage.setState({ nothing });
      window.setTimeout(() => {
        // Another click may have found nothing since: the line goes with the last of them.
        if (key === keys) stage.setState({ nothing: null });
      }, NOTHING_MS);
    },
  };
}

/**
 * Takes the creature at a point of `page`, as if the user had drawn the square around it. The place answers at once with
 * a ring (`TakenRings`), and says so where nothing is there. A click no page shows any more takes nothing. A creature
 * that has its token is taken no second time: the one taken last is read otherwise (`useRereading`), any other stays as
 * it is. `within`: the click fell into the square of a token there.
 */
export type TakeAt = (at: PagePoint, within?: Rect) => void;

export function useTaking(page: number): TakeAt {
  const { frames } = useBookSession();
  const work = useBookWork();
  const { stage, drawn, viewer } = useBookView();
  // Art for a statblock is a square of its own, whatever tokens the page has.
  const art = viewer.tool.kind === 'crop' && viewer.tool.for.kind === 'art';
  const rereading = useRereading(frames);
  const draw = useRef(drawn);
  draw.current = drawn;
  const gone = useRef(new AbortController());
  const last = useRef<{ readonly at: PagePoint; readonly time: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    gone.current = controller;
    return () => {
      controller.abort();
      stage.setState(({ takes }) => ({ takes: takes.filter((take) => take.page !== page) }));
    };
  }, [stage, page]);
  return useCallback((at: PagePoint, within?: Rect): void => {
    const { signal } = gone.current;
    const near = (other: PagePoint): boolean => Math.hypot(other.x - at.x, other.y - at.y) < SAME_PLACE;
    const before = last.current;
    const now = performance.now();
    // An Import writes the book as it was when it was pressed.
    if (!frames || work.book.busy || (before && now - before.time < DOUBLE_MS && near(before.at)) || stage.getState().takes.some((take) => take.page === page && !take.rect && !take.nothing && near(take.at))) return;
    last.current = { at, time: now };
    const click = clickAt(stage, page, at);
    const failed = (error: unknown): null => {
      if (!signal.aborted) console.error('[Atlas Books] What was clicked could not be found', error);
      return null;
    };
    const taken = art ? null : rereading.of(page, at);
    const standing = stage.getState().standing.get(page) ?? [];
    // Another one may stand before it.
    const known = figureUnder(standing.filter(({ rect }) => !(within && alike(rect, within)) && !taken?.rects.some((each) => alike(rect, each))), at);
    if (taken && !known) {
      work.book.coming.add(painted().then(() => rereading.next(taken, at, signal)).catch(failed).then((read) => {
        if (signal.aborted) return;
        click.answered(null);
        if (read === false) click.told('other');
      }));
      return;
    }
    const answer = known ? painted().then(() => known.rect) : frames.frameAt(page, at, signal);
    work.book.coming.add(answer.catch(failed).then((found) => {
      if (signal.aborted) return;
      const own = !art && found && work.store.getState().draft?.tokens.some(({ crop }) => crop.page === page && alike(found, crop.rect));
      const rect = own ? null : found;
      click.answered(rect);
      if (rect) draw.current({ page, rect, cut: known?.cut ?? { at: { x: at.x, y: at.y } } });
      else if (!within && !own) click.told('here');
    }));
  }, [frames, work, stage, page, rereading, art]);
}
