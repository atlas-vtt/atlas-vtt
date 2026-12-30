import { useCallback, useEffect, useRef } from 'react';
import { overlapArea, rectArea, type Rect } from '../../geometry/rect';
import type { PagePoint } from '../../read/spreads';
import { useBookSession } from '../panel/PanelContext';
import { useBookView } from '../scan/book/BookContext';
import type { CutStage, Take } from './cutStage';
import { figureUnder } from './standingFigures';

/** A click this near another that is still answered, in page points, is the same one, pressed twice. */
const SAME_PLACE = 14;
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

/**
 * Takes the creature at a point of `page`, as if the user had drawn the square around it. The place answers at once with
 * a ring (`TakenRings`), and says so where nothing is there. A click no page shows any more takes nothing. `within`: the
 * click fell into the square of a token there, whose own creature it takes no second time.
 */
export type TakeAt = (at: PagePoint, within?: Rect) => void;

export function useTaking(page: number): TakeAt {
  const { frames } = useBookSession();
  const { stage, drawn } = useBookView();
  const draw = useRef(drawn);
  draw.current = drawn;
  const gone = useRef(new AbortController());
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
    if (!frames || stage.getState().takes.some((take) => take.page === page && !take.rect && !take.nothing && Math.hypot(take.at.x - at.x, take.at.y - at.y) < SAME_PLACE)) return;
    const key = ++keys;
    stage.setState(({ takes }) => ({ takes: [...takes, { key, page, at, rect: null, nothing: false }], nothing: false }));
    const standing = stage.getState().standing.get(page) ?? [];
    const known = figureUnder(within ? standing.filter(({ rect }) => !alike(rect, within)) : standing, at);
    const answer = known ? painted().then(() => known.rect) : frames.frameAt(page, at, signal);
    answer.catch((error: unknown) => {
      if (!signal.aborted) console.error('[Atlas Books] What was clicked could not be found', error);
      return null;
    }).then((found) => {
      if (signal.aborted) return;
      const rect = found && within && alike(found, within) ? null : found;
      change(stage, key, rect ? { rect } : { nothing: true });
      if (rect) draw.current({ page, rect, cut: known?.cut ?? { at: { x: at.x, y: at.y } } });
      else if (!within) {
        stage.setState({ nothing: true });
        window.setTimeout(() => {
          // Another click may have found nothing since: the line goes with the last of them.
          if (key === keys) stage.setState({ nothing: false });
        }, NOTHING_MS);
      }
      window.setTimeout(() => stage.setState(({ takes }) => ({ takes: takes.filter((take) => take.key !== key) })), RING_GOES_MS);
    }, () => undefined);
  }, [frames, stage, page]);
}
