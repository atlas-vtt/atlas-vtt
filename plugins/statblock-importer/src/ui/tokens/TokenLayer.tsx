import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ExtractionState } from '../../extract/extractionState';
import { editBox } from '../../read/boxEdit';
import { drawnSquare, squareLetGo } from '../../read/drawnSquare';
import { pointIn, type PagePoint } from '../../read/spreads';
import type { DraftToken } from '../../scanJob/book/bookDraft';
import { CutLayer } from '../cut/TouchUpLayer';
import { StandingShown } from '../cut/PageTaking';
import { useCutStage } from '../cut/useCut';
import { useFromCorner } from '../cut/useFromCorner';
import { usePagePress } from '../cut/usePagePress';
import { useStandingPointer } from '../cut/useStandingPointer';
import { useTaking, type TakeAt } from '../cut/useTaking';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from '../read/placed';
import { useBookWork, useExtractionState } from '../scan/useExtraction';
import { useBookView } from '../scan/book/BookContext';
import { CropPreview, SquareDim, TokenBox } from '../scan/book/PageOverlays';

const NO_TOKENS: readonly DraftToken[] = [];

const PageTokens = React.memo(function PageTokens({ tokens, page, onTake }: { readonly tokens: readonly DraftToken[]; readonly page: PageSize; readonly onTake: TakeAt }): React.JSX.Element {
  return <>{tokens.map((token) => <TokenBox key={token.id} token={token} page={page} onTake={onTake} />)}</>;
});

/**
 * The token tool over one page of the reader: the page's tokens, each square moved and resized where it stands, and a
 * drag anywhere else draws a new one around where it began, the rest of the spread dimmed while it is drawn, a click takes the creature there. After an import
 * either takes the book up again.
 */
export const TokenLayer = React.memo(function TokenLayer({ page }: { page: number }): React.JSX.Element {
  const job = useBookSession();
  const work = useBookWork();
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
  const dragging = useRef(false);
  const dragBounds = useRef<DOMRect | null>(null);
  const [localTo, setLocalTo] = useState<PagePoint | null>(null);
  const size = useMemo(() => job.document.pageSize(page), [job.document, page]);
  const { tool, edit } = viewer;
  const drag = tool.kind === 'crop' && tool.drag?.page === page ? tool.drag : null;
  const corner = useFromCorner(layer, drag !== null);
  useEffect(() => {
    if (!drag) {
      dragging.current = false;
      dragBounds.current = null;
      setLocalTo(null);
      return undefined;
    }
    const win = layer.current?.ownerDocument.defaultView;
    if (!win) return undefined;
    const invalidate = (): void => { dragBounds.current = null; };
    win.addEventListener('scroll', invalidate, true);
    win.addEventListener('wheel', invalidate, { passive: true, capture: true });
    win.addEventListener('resize', invalidate);
    return () => {
      win.removeEventListener('scroll', invalidate, true);
      win.removeEventListener('wheel', invalidate, true);
      win.removeEventListener('resize', invalidate);
    };
  }, [drag]);
  const pointAt = (event: React.PointerEvent, cacheBounds = false): PagePoint => {
    let bounds = dragBounds.current;
    if (!bounds) {
      bounds = layer.current?.getBoundingClientRect() ?? null;
      if (cacheBounds) dragBounds.current = bounds;
    }
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const standing = useStandingPointer(page);
  const take = useTaking(page);
  // After an import the next creature is taken as the last was: the book is taken up again with it.
  const goOn = (): void => {
    standing.leave();
    if (resting) work.book.reopen();
  };
  const press = usePagePress(drag !== null, (at) => {
    goOn();
    take(at);
  }, (from) => {
    goOn();
    // The pages may have moved under the pointer since it was pressed.
    dragBounds.current = null;
    dispatch({ type: 'dragStart', page, at: from });
  });
  const finish = (event: React.PointerEvent): void => {
    const from = drag?.origin ?? press.dragged();
    // A pointer let go that was never pressed here, as while an Import runs, draws nothing from where the last one began.
    press.cancel();
    if (!from) {
      if (dragging.current || dragBounds.current) {
        dragging.current = false;
        dragBounds.current = null;
        setLocalTo(null);
        dispatch({ type: 'cancel' });
      }
      return;
    }
    const end = pointAt(event);
    dragging.current = false;
    dragBounds.current = null;
    setLocalTo(null);
    const rect = squareLetGo(from, end, size, event.altKey);
    if (rect) {
      drawn({ page, rect });
      return;
    }
    dispatch({ type: 'cancel' });
    take(from);
  };
  const dragTo = drag ? (localTo ?? drag.to) : null;
  const cropping = drag && dragTo ? drawnSquare(drag.origin, dragTo, size, corner.held) : null;
  const drawing = (tool.kind === 'crop' && tool.drag !== null) || edit !== null;
  const framed = useCutStage((state) => state.framed);
  const square = cropping ?? (edit?.page === page ? editBox(edit.rect, edit.grip, edit.from, edit.to, size) : !drawing && framed?.page === page ? framed.rect : null);
  const squareInSpread = drawing || framed !== null;
  return (
    <div
      ref={layer}
      className="asi-reader-tool__layer asi-token-layer"
      data-drawing="crop"
      data-standing={standing.over ? '' : undefined}
      onPointerDown={(event) => {
        // An Import writes the book as it was when it was pressed: nothing is drawn until it has ended.
        if (event.button !== 0 || work.book.busy) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
        dragBounds.current = null;
        setLocalTo(null);
        press.down(event, pointAt(event, true));
      }}
      onPointerMove={(event) => {
        if (press.move(event)) return;
        if (!dragging.current) {
          standing.move(event, () => pointAt(event));
          return;
        }
        corner.follow(event);
        const next = pointAt(event, true);
        setLocalTo((prev) => (prev && prev.x === next.x && prev.y === next.y ? prev : next));
      }}
      onPointerUp={(event) => {
        if (!press.up(event)) {
          finish(event);
          return;
        }
        dragging.current = false;
        dragBounds.current = null;
      }}
      onPointerLeave={standing.leave}
      onPointerCancel={() => {
        press.cancel();
        dragging.current = false;
        dragBounds.current = null;
        setLocalTo(null);
        dispatch({ type: 'cancel' });
      }}
    >
      {standing.over && <StandingShown figure={standing.over} page={size} />}
      <PageTokens tokens={pageTokens} page={size} onTake={take} />
      <SquareDim rect={square} active={squareInSpread} page={size} />
      <CutLayer page={page} size={size} />
      {cropping && <CropPreview rect={cropping} page={size} />}
    </div>
  );
});
