import React from 'react';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageSize } from '../read/placed';
import { isOwner, ownerName, type CutOwner } from './cutStage';
import { useCutStage, useFigureOutcome, useFigureOutline } from './useCut';

/** A figure's outline as a fine line of light, dark at its sides, so it reads on white paper and dark art alike. */
function Lines({ outline }: { readonly outline: string }): React.JSX.Element {
  return (
    <>
      <path className="asi-cut-line asi-cut-line--shade" d={outline} />
      <path className="asi-cut-line" d={outline} />
    </>
  );
}

/** The outline over the whole of its page. */
export function OutlineLines({ outline, page, settled }: { readonly outline: string; readonly page: PageSize; readonly settled: boolean }): React.JSX.Element {
  return (
    <svg className="asi-cut-lines" viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" data-settled={settled || undefined} aria-hidden="true">
      <Lines outline={outline} />
    </svg>
  );
}

/**
 * What is taken of a square, on it while it or its row is pointed at: its figure's outline, also where it reaches past
 * the square, and the rest of the square dimmed a little. While the figure of a square just drawn or moved is looked
 * for, a slow sheen passes over it once that takes a moment.
 */
export function SquareFigure({ owner, crop, held }: { readonly owner: CutOwner; readonly crop: Crop; readonly held: boolean }): React.JSX.Element | null {
  const pointed = useCutStage((state) => isOwner(state.pointed, owner) && state.touching === null && state.lit.length === 0 && !(owner.kind === 'token' && state.morph?.id === owner.id && !state.morph.there)) && crop.cut !== undefined && !held;
  const sought = useCutStage((state) => state.sought.has(ownerName(owner)));
  const outcome = useFigureOutcome(crop);
  const outline = useFigureOutline(crop, pointed);
  const [x0, y0, x1, y1] = crop.rect;
  const box = `${x0} ${y0} ${x1 - x0} ${y1 - y0}`;
  if (sought && crop.cut && outcome === null && !held) return <span className="asi-cut-sheen" aria-hidden="true" />;
  if (!outline) return null;
  return (
    <span className="asi-cut-taken" aria-hidden="true">
      <svg className="asi-cut-taken__rest" viewBox={box}><path d={`M${x0} ${y0}H${x1}V${y1}H${x0}Z${outline}`} fillRule="evenodd" /></svg>
      <svg className="asi-cut-taken__lines" viewBox={box}><Lines outline={outline} /></svg>
    </span>
  );
}
