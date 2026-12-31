import React, { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { useBookSession } from '../panel/PanelContext';
import { useBookView, useDraft } from '../scan/book/BookContext';
import { useExtractionState } from '../scan/useExtraction';
import { cropOf, type CutOwner } from './cutStage';
import { FigureLifts } from './FigureLifts';
import { useCutStage, useFigureOutcome } from './useCut';
import { useStandingFigures } from './useStandingFigures';

/** Finding a figure is said only once it takes this long, as the sheen over its square shows. */
const SAID_AFTER_MS = 150;

/** What becomes of the figure of `owner`'s square, for a screen reader. */
function Said({ owner }: { readonly owner: CutOwner }): React.JSX.Element | null {
  const crop = cropOf(useDraft(), owner);
  return crop?.cut ? <SaidOf crop={crop} /> : null;
}

function SaidOf({ crop }: { readonly crop: NonNullable<ReturnType<typeof cropOf>> }): React.JSX.Element {
  const outcome = useFigureOutcome(crop);
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (outcome !== null) return undefined;
    const timer = window.setTimeout(() => setLong(true), SAID_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [crop, outcome]);
  return <>{outcome === 'none' ? t('cut.none') : outcome === null && long ? t('cut.finding') : ''}</>;
}

/**
 * What a view of the book shows of its figures beside its pages and its list: those just found, on their way from the
 * one to the other, and in words for a screen reader. `onTouch`: a figure is touched up from now on.
 */
export function CutOutShown({ onTouch }: { readonly onTouch?: () => void }): React.JSX.Element | null {
  const { viewer } = useBookView();
  const { figures, cutOuts } = useBookSession();
  const touching = useCutStage((state) => state.touching !== null);
  const latest = useCutStage((state) => state.latest);
  useEffect(() => {
    if (!cutOuts) return undefined;
    // The cutter makes itself ready once figures can be asked for here, never for a book that is only read.
    const timer = window.setTimeout(() => cutOuts.warm(), 80);
    return () => window.clearTimeout(timer);
  }, [cutOuts]);
  const { stage } = useBookView();
  // What was imported is a token of Atlas by now: no click on its page makes it another one.
  const saved = useExtractionState((state) => state.step === 'saved');
  useEffect(() => {
    if (saved) stage.setState({ taken: null });
  }, [saved, stage]);
  useEffect(() => {
    if (touching) onTouch?.();
  }, [touching, onTouch]);
  // Another square being drawn, or a figure touched up, has the pages and their worker to itself.
  useStandingFigures(!touching && viewer.edit === null && viewer.tool.kind === 'crop' && viewer.tool.drag === null);
  if (!figures) return null;
  return (
    <>
      <FigureLifts />
      <p className="asi-visually-hidden" role="status">{latest && <Said owner={latest} />}</p>
    </>
  );
}
