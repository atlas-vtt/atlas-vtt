import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { CUT, type CutChoice } from '../../cutOut/cutChoice';
import type { BookWork } from '../../book/bookWork';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { FigureOutcome } from '../../tokens/Figures';
import { useBookSession, usePanel } from '../panel/PanelContext';
import { useBookView } from '../scan/book/BookContext';
import { useBookWork } from '../scan/useExtraction';
import { cropOf, ownerName, type CutOwner, type CutStageState } from './cutStage';

const NEVER = (): (() => void) => () => undefined;

export function useCutStage<T>(select: (state: CutStageState) => T): T {
  return useStore(useBookView().stage, select);
}

/** Whether the figure of a square to be cut out was found; `null` until that is known, and for a square shown as printed. */
export function useFigureOutcome(crop: Crop): FigureOutcome | null {
  const { figures } = useBookSession();
  return useSyncExternalStore(figures?.subscribe ?? NEVER, () => (crop.cut ? figures?.outcome(crop) ?? null : null));
}

/** The outline of the square's figure in page points, looked for while `wanted`; `null` until it is known, and for none. */
export function useFigureOutline(crop: Crop, wanted: boolean): string | null {
  const { figures } = useBookSession();
  const outline = useSyncExternalStore(figures?.subscribe ?? NEVER, () => (wanted ? figures?.outline(crop) ?? null : null));
  const missing = wanted && outline === null;
  useEffect(() => {
    if (!missing || !figures) return undefined;
    const controller = new AbortController();
    figures.use(crop, (figure) => figure?.outline(), controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) console.error('[Atlas Books] A figure could not be cut out', error);
    });
    return () => controller.abort();
  }, [missing, figures, crop]);
  return outline || null;
}

/** How the square's art is freed from its page from now on. */
export function setCut(work: Pick<BookWork, 'book' | 'store'>, owner: CutOwner, cut: CutChoice | null): void {
  if (owner.kind === 'token') {
    work.book.edit({ type: 'cutTokens', ids: [owner.id], cut });
    return;
  }
  const { draft } = work.store.getState();
  const crop = draft && cropOf(draft, owner);
  if (crop) work.book.edit({ type: 'setArt', id: owner.statblockId, art: { kind: 'crop', crop: { page: crop.page, rect: crop.rect, ...(cut ? { cut } : {}) } } });
}

/** Removes the background of a square, or keeps it, which then holds for the next square drawn. Corrections made before come back with the figure. */
export function useBackground(owner: CutOwner): (remove: boolean) => void {
  const work = useBookWork();
  const { stage } = useBookView();
  const { settings } = usePanel();
  return useCallback((remove: boolean): void => {
    const { draft } = work.store.getState();
    const cut = (draft && cropOf(draft, owner))?.cut;
    if (!remove && cut) {
      stage.corrections.set(ownerName(owner), cut);
      // A square's name is given again once it is gone.
      const off = work.store.subscribe((state) => {
        if (state.draft && cropOf(state.draft, owner)) return;
        stage.corrections.delete(ownerName(owner));
        off();
      });
    }
    setCut(work, owner, remove ? stage.corrections.get(ownerName(owner)) ?? CUT : null);
    settings.setRemoveBackground(remove);
  }, [work, stage, settings, owner]);
}
