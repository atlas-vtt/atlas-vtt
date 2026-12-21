import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ExtractionState } from '../../extract/extractionState';
import { editBox, LEAST_SIDE } from '../../read/boxEdit';
import { pointIn, squareFrom, type PagePoint } from '../../read/spreads';
import type { DraftToken } from '../../scanJob/book/bookDraft';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from '../read/placed';
import { useExtractionState } from '../scan/useExtraction';
import { useBookView } from '../scan/book/BookContext';
import { CropPreview, SquareDim, TokenBox } from '../scan/book/PageOverlays';

const NO_TOKENS: readonly DraftToken[] = [];

const PageTokens = React.memo(function PageTokens({ tokens, page }: { readonly tokens: readonly DraftToken[]; readonly page: PageSize }): React.JSX.Element {
  return <>{tokens.map((token) => <TokenBox key={token.id} token={token} page={page} />)}</>;
});

/**
 * The token tool over one page of the reader: the page's tokens, each square moved and resized where it stands, and a
 * drag anywhere else draws a new one, the rest of the spread dimmed while it is drawn. After an import, until the book
 * is taken up again, the tokens show and nothing is drawn.
 */
export const TokenLayer = React.memo(function TokenLayer({ page }: { page: number }): React.JSX.Element {
  const job = useBookSession();
  const { viewer, dispatch, drawn } = useBookView();
  const resting = useExtractionState((state) => state.step === 'saved');
  const selectPageTokens = useMemo(() => {
    let lastAll: readonly DraftToken[] | null = null;
    let lastPage: readonly DraftToken[] = NO_TOKENS;
    return (state: ExtractionState): readonly DraftToken[] => {
      const nextAll = state.draft?.tokens ?? NO_TOKENS;
      if (nextAll === lastAll) return lastPage;
      lastAll = nextAll;
      const filtered = nextAll.filter((token) => token.crop.page === page);
      if (filtered.length === lastPage.length && filtered.every((token, index) => token === lastPage[index])) return lastPage;
      lastPage = filtered;
      return lastPage;
    };
  }, [page]);
  const pageTokens = useExtractionState(selectPageTokens);
  const layer = useRef<HTMLDivElement>(null);
  const dragBounds = useRef<DOMRect | null>(null);
  const [localTo, setLocalTo] = useState<PagePoint | null>(null);
  const size = useMemo(() => job.document.pageSize(page), [job.document, page]);
  const { tool, edit } = viewer;
  const drag = tool.kind === 'crop' && tool.drag?.page === page ? tool.drag : null;
  useEffect(() => {
    if (!drag) {
      dragBounds.current = null;
      setLocalTo(null);
    }
  }, [drag]);
  const pointAt = (event: React.PointerEvent, cachedBounds: DOMRect | null = null): PagePoint => {
    const bounds = cachedBounds ?? layer.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const finish = (event: React.PointerEvent): void => {
    if (!drag) return;
    const end = pointAt(event, dragBounds.current);
    dragBounds.current = null;
    setLocalTo(null);
    const rect = squareFrom(drag.origin, end, size);
    if (rect[2] - rect[0] < LEAST_SIDE || rect[3] - rect[1] < LEAST_SIDE) dispatch({ type: 'cancel' });
    else drawn({ page, rect });
  };
  const dragTo = drag ? (localTo ?? drag.to) : null;
  const cropping = drag && dragTo ? squareFrom(drag.origin, dragTo, size) : null;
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
        const bounds = layer.current?.getBoundingClientRect() ?? null;
        dragBounds.current = bounds;
        setLocalTo(null);
        dispatch({ type: 'dragStart', page, at: pointAt(event, bounds) });
      }}
      onPointerMove={(event) => {
        if (!drag) return;
        const next = pointAt(event, dragBounds.current);
        setLocalTo((prev) => (prev && prev.x === next.x && prev.y === next.y ? prev : next));
      }}
      onPointerUp={finish}
      onPointerCancel={() => {
        dragBounds.current = null;
        setLocalTo(null);
        dispatch({ type: 'cancel' });
      }}
    >
      <PageTokens tokens={pageTokens} page={size} />
      <SquareDim rect={square} active={squareInSpread} page={size} />
      {cropping && <CropPreview rect={cropping} page={size} />}
    </div>
  );
});
