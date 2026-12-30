import { useMemo } from 'react';
import type { FrameFinder } from '../../cutOut/work/frameAt';
import type { CutPlace } from '../../cutOut/cutChoice';
import { containsPoint, sameRect } from '../../geometry/rect';
import type { PagePoint } from '../../read/spreads';
import type { Crop } from '../../scanJob/book/bookDraft';
import { outlineMorph } from '../../tokens/outlineMorph';
import { useBookSession } from '../panel/PanelContext';
import { useBookView } from '../scan/book/BookContext';
import { useBookWork } from '../scan/useExtraction';
import type { TakenToken } from './cutStage';
import { nameTaken } from './nameTaken';
import { onOutline } from './standingFigures';

/** Clicks this near one another, in page points, are at the same place. */
export const SAME_PLACE = 14;
/** As many readings as a place has at most, and the page's own: after them all have been seen. */
const MOST = 5;
/** Two figures that share more than this of what they cover are the same one. */
const SAME = 0.85;

export interface Rereading {
  /** The token just clicked into the list, where `at` lies on its creature and nothing of it was corrected by hand; `null` for any other place. */
  readonly of: (page: number, at: PagePoint) => TakenToken | null;
  /** Makes the token one of the next thing `at` may mean; whether there is another. */
  readonly next: (taken: TakenToken, at: PagePoint, signal: AbortSignal) => Promise<boolean>;
}

/** Where to look on from: the next reading of the same place, or all there are of another one. */
function placeAfter({ at: before }: NonNullable<Crop['cut']>, { x, y }: PagePoint): Required<Pick<CutPlace, 'x' | 'y' | 'turn'>> {
  // A place the page itself told of was the middle of a picture, not one that was clicked.
  return before && !before.told && Math.hypot(before.x - x, before.y - y) < SAME_PLACE ? { x: before.x, y: before.y, turn: (before.turn ?? 0) + 1 } : { x, y, turn: 0 };
}

/**
 * A second click on a creature just taken means that not all of it was meant, or too much: it takes the next reading of
 * that place for the same token. Only of the token made last, and only as long as it stands as it was found: a square
 * moved by hand or a figure touched up is as the user wants it, and an older token changes by no stray click.
 */
export function useRereading(frames: FrameFinder | null): Rereading {
  const session = useBookSession();
  const work = useBookWork();
  const { stage } = useBookView();
  return useMemo((): Rereading => {
    const cropNow = (id: string): Crop | null => work.store.getState().draft?.tokens.find((token) => token.id === id)?.crop ?? null;
    return {
      of: (page, at) => {
        const { taken } = stage.getState();
        const crop = taken && cropNow(taken.id);
        if (!taken || !crop?.cut?.at || crop.cut.marks || crop.page !== page || !taken.rects.some((rect) => sameRect(rect, crop.rect))) return null;
        const outline = session.figures?.outline(crop);
        return (outline ? onOutline(outline, at) : containsPoint(crop.rect, at.x, at.y)) ? taken : null;
      },
      next: async (taken, at, signal) => {
        const { figures } = session;
        const crop = cropNow(taken.id);
        if (!frames || !figures || !crop?.cut) return false;
        const { x, y, turn } = placeAfter(crop.cut, at);
        const outlineOf = (of: Crop): Promise<string> => figures.use(of, (figure) => figure?.outline() ?? '', signal);
        const before = await outlineOf(crop);
        for (let each = turn; each < turn + MOST; each++) {
          const rect = await frames.frameAt(crop.page, { x, y }, signal, { turn: each });
          if (!rect) return false;
          const next: Crop = { page: crop.page, rect, cut: { at: { x, y, ...(each > 0 ? { turn: each } : {}) } } };
          const outline = await outlineOf(next);
          if (outline === '') continue;
          const morph = before === '' ? null : outlineMorph(before, outline);
          if (morph && morph.shared > SAME) continue;
          // Moved, corrected or taken away meanwhile, it is the user's.
          if (cropNow(taken.id) !== crop) return true;
          const name = work.store.getState().draft?.tokens.find(({ id }) => id === taken.id)?.name;
          stage.setState((state) => ({ morph: morph && { id: taken.id, page: crop.page, way: morph, from: crop.rect, to: rect, there: false }, offer: null, taken: state.taken && { ...state.taken, rects: [...state.taken.rects, rect] } }));
          work.book.edit({ type: 'rereadToken', id: taken.id, crop: next });
          const { taken: now } = stage.getState();
          if (now && name === now.name) work.book.coming.add(nameTaken(session, work, stage, { id: taken.id, name, crop: next }));
          return true;
        }
        return false;
      },
    };
  }, [session, work, stage, frames]);
}
