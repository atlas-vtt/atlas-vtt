import { useCallback } from 'react';
import { useBookView } from '../scan/book/BookContext';
import { useBookWork } from '../scan/useExtraction';
import { cropOf } from './cutStage';
import { touchUp, type TouchUpAction } from './touchUpState';
import { setCut } from './useCut';

/** Does something to the strokes of the square being touched up: into the draft, with the way back kept in the view. */
export function useTouchUp(): (action: TouchUpAction) => void {
  const { stage } = useBookView();
  const work = useBookWork();
  return useCallback((action: TouchUpAction): void => {
    const { touching, steps } = stage.getState();
    const { draft } = work.store.getState();
    const crop = touching && draft && cropOf(draft, touching);
    const next = crop && touchUp(crop.cut, steps, action);
    if (!touching || !next) return;
    stage.setState({ steps: next.steps });
    setCut(work, touching, next.cut);
  }, [stage, work]);
}
