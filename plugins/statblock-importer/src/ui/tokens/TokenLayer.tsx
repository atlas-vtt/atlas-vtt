import React, { useRef } from 'react';
import { editBox, LEAST_SIDE } from '../../read/boxEdit';
import { pointIn, squareFrom, type PagePoint } from '../../read/spreads';
import { useBookSession } from '../panel/PanelContext';
import { useExtractionState } from '../scan/useExtraction';
import { useBookView, useDraft } from '../scan/book/BookContext';
import { CropPreview, SquareDim, TokenBox } from '../scan/book/PageOverlays';

/**
 * The token tool over one page of the reader: the page's tokens, each square moved and resized where it stands, and a
 * drag anywhere else draws a new one, the rest of the spread dimmed while it is drawn. After an import, until the book
 * is taken up again, the tokens show and nothing is drawn.
 */
export function TokenLayer({ page }: { page: number }): React.JSX.Element {
  const job = useBookSession();
  const draft = useDraft();
  const { viewer, dispatch, drawn } = useBookView();
  const resting = useExtractionState((state) => state.step === 'saved');
  const layer = useRef<HTMLDivElement>(null);
  const size = job.document.pageSize(page);
  const { tool, edit } = viewer;
  const drag = tool.kind === 'crop' && tool.drag?.page === page ? tool.drag : null;
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = layer.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const finish = (event: React.PointerEvent): void => {
    if (!drag) return;
    const rect = squareFrom(drag.origin, pointAt(event), size);
    if (rect[2] - rect[0] < LEAST_SIDE || rect[3] - rect[1] < LEAST_SIDE) dispatch({ type: 'cancel' });
    else drawn({ page, rect });
  };
  const cropping = drag ? squareFrom(drag.origin, drag.to, size) : null;
  const square = cropping ?? (edit?.page === page ? editBox(edit.rect, edit.grip, edit.from, edit.to, size) : null);
  const squareInSpread = (tool.kind === 'crop' && tool.drag !== null) || edit !== null;
  return (
    <div
      ref={layer}
      className="asi-reader-tool__layer asi-token-layer"
      data-drawing={resting ? undefined : 'crop'}
      onPointerDown={(event) => {
        if (resting || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dispatch({ type: 'dragStart', page, at: pointAt(event) });
      }}
      onPointerMove={(event) => {
        if (drag) dispatch({ type: 'dragMove', at: pointAt(event) });
      }}
      onPointerUp={finish}
      onPointerCancel={() => dispatch({ type: 'cancel' })}
    >
      {draft.tokens.filter((token) => token.crop.page === page).map((token) => <TokenBox key={token.id} token={token} page={size} />)}
      <SquareDim rect={square} active={squareInSpread} page={size} />
      {cropping && <CropPreview rect={cropping} page={size} />}
    </div>
  );
}
