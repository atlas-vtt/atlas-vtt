import React, { useRef } from 'react';
import { t } from '../../../i18n';
import { editBox, LEAST_SIDE } from '../../../read/boxEdit';
import { drawnSquare, squareLetGo } from '../../../read/drawnSquare';
import { pointIn, rectFrom, type PagePoint } from '../../../read/spreads';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { CutLayer } from '../../cut/TouchUpLayer';
import { StandingShown } from '../../cut/PageTaking';
import { useCutStage } from '../../cut/useCut';
import { useFromCorner } from '../../cut/useFromCorner';
import { usePagePress } from '../../cut/usePagePress';
import { useStandingPointer } from '../../cut/useStandingPointer';
import { useTaking } from '../../cut/useTaking';
import { Skeleton } from '../../common/primitives';
import { useBookSession } from '../../panel/PanelContext';
import { useExtractionState, useOwnPrint } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { useFieldHighlight } from './fieldHighlight';
import { ArtMark, BoxPreview, CropPreview, FieldHighlight, ReadingBox, SquareDim, TokenBox } from './PageOverlays';
import { StatblockBox } from './StatblockBox';
import { PointPreview } from './PointPreview';
import { chipText, pointedWords, withoutLabel, type Pointed } from './pointWords';
import { regionOf } from '../../../scanJob/fieldRegions';
import { useTemplateFields } from './useTemplateFields';
import { useFixActions } from './useFixActions';
import { usePageWords } from './wordCache';
import { rectArea, type Rect } from '../../../geometry/rect';
import { partsOn } from '../../../scanJob/book/statblockParts';
import { offersOf } from '../../../scanJob/book/offers';
import { OfferedPlace } from './OfferedPlace';
import { useStatblocksInView } from './shownStatblock';
import { TeachOverlay } from './TeachOverlay';
import { useMarking } from './useMarking';
import type { PageSlot } from '../../read/SpreadView';
import { usePageRender } from '../../read/useScanRender';

/** A pointing's box grows by this many points each way, so a click on a word takes it. */
const POINT_REACH = 1;

const grown = (rect: Rect): Rect => [rect[0] - POINT_REACH, rect[1] - POINT_REACH, rect[2] + POINT_REACH, rect[3] + POINT_REACH];

/**
 * One page of the spread at its size on screen, rendered for it, with what the mode shows over it:
 * the statblocks' boxes (each part of one set in several numbered), their art, the boxes still being
 * read, the places the one shown may go on at (`OfferedPlace`) and what teaching the book asks about, or the tokens. While a square or a box is to be drawn, a drag
 * on the page draws it; while a value is pointed at, a drag takes the words it touches; while a square is drawn, moved or resized, all of the spread but the
 * square is dimmed. On a book read by its own print a drag over a statblock's words marks them, for the user to say what
 * they are (`useMarking`).
 */
export function PageView({ page, width, height, scale, base, deferRenderMs = 0, slotFallback, onEmptyPress }: PageSlot): React.JSX.Element {
  const job = useBookSession();
  const draft = useDraft();
  const { viewer, dispatch, drawn, words: wordCache } = useBookView();
  const fixes = useFixActions();
  const bitmap = usePageRender(page, scale, base, deferRenderMs, slotFallback)?.bitmap ?? null;
  const box = useRef<HTMLDivElement>(null);
  const size = job.document.pageSize(page);
  const adding = useExtractionState((state) => state.adding);
  const { tool } = viewer;
  const drawing = tool.kind !== 'browse';
  const drag = tool.kind !== 'browse' && tool.drag?.page === page ? tool.drag : null;
  const own = useOwnPrint() && viewer.mode === 'statblocks';
  const words = usePageWords(wordCache, page, own || tool.kind === 'point' || tool.kind === 'box');
  const marks = useMarking({ page, size, words, at: (event) => pointAt(event) });
  const pointedStatblock = tool.kind === 'point' ? draft.statblocks.find((each) => each.id === tool.statblockId) ?? null : null;
  const label = useTemplateFields(pointedStatblock).find((field) => tool.kind === 'point' && field.key === tool.key)?.label;
  const pointed = drag && tool.kind === 'point' ? withoutLabel(pointedWords(words ?? [], page, grown(rectFrom(drag.origin, drag.to, size))), page, label) : null;
  const chip = pointed && pointedStatblock && tool.kind === 'point' ? chipText(pointed, words ?? [], regionOf(pointedStatblock, tool.key), pointedStatblock.read[tool.key]) : '';
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = box.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  // A square may be drawn, or taken by a click.
  const taking = tool.kind === 'crop';
  const corner = useFromCorner(box, taking && drag !== null);
  const standing = useStandingPointer(page);
  const take = useTaking(page);
  const press = usePagePress(taking && drag !== null, (at) => {
    standing.leave();
    take(at);
  }, (from) => {
    standing.leave();
    dispatch({ type: 'dragStart', page, at: from });
  });
  const finish = (event: React.PointerEvent): void => {
    const from = drag?.origin ?? (taking ? press.dragged() : null);
    press.cancel();
    if (!from) return;
    if (taking) {
      const square = squareLetGo(from, pointAt(event), size, event.altKey);
      if (square) {
        drawn({ page, rect: square });
        return;
      }
      dispatch({ type: 'cancel' });
      take(from);
      return;
    }
    // A statblock's box and a pointing are as the user draws them; art and tokens are square.
    const rect = rectFrom(from, pointAt(event), size);
    if (tool.kind === 'mark') {
      marks.end(rect);
      return;
    }
    if (tool.kind === 'point') {
      point(tool.statblockId, tool.key, pointedWords(words ?? [], page, grown(rect)), rect);
      return;
    }
    if (rect[2] - rect[0] < LEAST_SIDE || rect[3] - rect[1] < LEAST_SIDE) {
      dispatch({ type: 'cancel' });
      return;
    }
    drawn({ page, rect });
  };
  /**
   * A pointing lets go: the words it took fix the value, or the card asks what they could not settle. A click beside any
   * word takes none.
   */
  const point = (statblockId: string, key: string, taken: Pointed, rect: Rect): void => {
    const statblock = draft.statblocks.find((each) => each.id === statblockId);
    const small = rect[2] - rect[0] < LEAST_SIDE && rect[3] - rect[1] < LEAST_SIDE;
    if (!statblock || (small && taken.words.length === 0)) {
      dispatch({ type: 'cancel' });
      return;
    }
    const followUp = fixes.pointed(statblock, key, taken);
    dispatch({ type: 'dragEnd' });
    if (followUp) dispatch({ type: 'card', card: { statblockId, key, followUp } });
  };
  // The smaller of two frames lies over the larger, so both can be pressed.
  const parts = viewer.mode === 'statblocks' ? partsOn(draft.statblocks, page).sort((a, b) => rectArea(b.rect) - rectArea(a.rect)) : [];
  const edit = viewer.edit?.of.kind === 'frame' ? null : viewer.edit;
  const cropping = drag && tool.kind === 'crop' ? drawnSquare(drag.origin, drag.to, size, corner.held) : null;
  const squareDrawn = (tool.kind === 'crop' && tool.drag !== null) || edit !== null;
  const framed = useCutStage((state) => state.framed);
  const square = cropping ?? (edit?.page === page ? editBox(edit.rect, edit.grip, edit.from, edit.to, size) : !squareDrawn && framed?.page === page ? framed.rect : null);
  const squareInSpread = squareDrawn || framed !== null;
  const highlight = useFieldHighlight(page);
  const { shown } = useStatblocksInView();
  const offers = shown && viewer.mode === 'statblocks' && (tool.kind === 'browse' || tool.kind === 'mark') ? offersOf(shown, draft.statblocks).filter((offer) => offer.page === page) : [];
  return (
    <div
      ref={box}
      className="asi-book-page"
      style={{ width, height }}
      data-drawing={drawing ? tool.kind : undefined}
      data-standing={standing.over ? '' : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        if (!drawing) {
          if (own) marks.press(event);
          if (event.target === event.currentTarget) onEmptyPress(event);
          return;
        }
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        if (taking) press.down(event, pointAt(event));
        else dispatch({ type: 'dragStart', page, at: pointAt(event) });
      }}
      onPointerMove={(event) => {
        if (press.move(event)) return;
        if (taking && !drag) standing.move(event, () => pointAt(event));
        else if (drag) {
          if (taking) corner.follow(event);
          dispatch({ type: 'dragMove', at: pointAt(event) });
        }
        else marks.move(event);
      }}
      onPointerUp={(event) => {
        marks.release();
        if (!press.up(event)) finish(event);
      }}
      onPointerLeave={standing.leave}
      onPointerCancel={() => {
        marks.release();
        press.cancel();
        dispatch({ type: 'cancel' });
      }}
    >
      {!bitmap && <Skeleton className="asi-book-page__placeholder" live />}
      <BitmapCanvas bitmap={bitmap} className="asi-book-page__canvas asi-region__canvas" label={t('book.pageLabel', { page: page + 1 })} />
      {parts.map((part) => <StatblockBox key={`${part.statblock.id}-${part.at}`} part={part} page={size} />)}
      {shown && offers.map((offer) => <OfferedPlace key={offer.rect.join()} statblockId={shown.id} offer={offer} page={size} />)}
      <FieldHighlight rects={highlight} page={size} />
      {viewer.mode === 'statblocks' && draft.statblocks.flatMap((statblock) => (statblock.art?.kind === 'crop' && statblock.art.crop.page === page ? [<ArtMark key={`art-${statblock.id}`} statblock={statblock} crop={statblock.art.crop} page={size} />] : []))}
      {viewer.mode === 'statblocks' && adding.filter((box) => box.page === page).map((box) => <ReadingBox key={box.key} rect={box.rect} page={size} />)}
      {viewer.mode === 'tokens' && draft.tokens.filter((token) => token.crop.page === page).map((token) => <TokenBox key={token.id} token={token} page={size} onTake={take} />)}
      <TeachOverlay page={page} size={size} />
      {drag && tool.kind === 'box' && <BoxPreview rect={rectFrom(drag.origin, drag.to, size)} page={size} />}
      {drag && pointed && <PointPreview drag={rectFrom(drag.origin, drag.to, size)} words={pointed.words} text={chip} page={size} />}
      {marks.overlay}
      {standing.over && <StandingShown figure={standing.over} page={size} />}
      <SquareDim rect={square} active={squareInSpread} page={size} />
      <CutLayer page={page} size={size} />
      {cropping && <CropPreview rect={cropping} page={size} />}
    </div>
  );
}
