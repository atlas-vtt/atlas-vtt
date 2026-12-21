import React, { useRef } from 'react';
import { t } from '../../../i18n';
import { editBox, LEAST_SIDE } from '../../../read/boxEdit';
import { pointIn, rectFrom, squareFrom, type PagePoint } from '../../../read/spreads';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { Skeleton } from '../../common/primitives';
import { useBookSession } from '../../panel/PanelContext';
import { useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { useFieldHighlight } from './fieldHighlight';
import { ArtMark, BoxPreview, CropPreview, FieldHighlight, ReadingBox, SquareDim, StatblockBox, TokenBox } from './PageOverlays';
import { PointPreview } from './PointPreview';
import { chipText, pointedWords, withoutLabel, type Pointed } from './pointWords';
import { regionOf } from '../../../scanJob/fieldRegions';
import { useTemplateFields } from './useTemplateFields';
import { useFixActions } from './useFixActions';
import { usePageWords } from './wordCache';
import type { Rect } from '../../../geometry/rect';
import { partsOn } from '../../../scanJob/book/statblockParts';
import { TeachOverlay } from './TeachOverlay';
import type { PageSlot } from '../../read/SpreadView';
import { usePageRender } from '../../read/useScanRender';

/** A pointing's box grows by this many points each way, so a click on a word takes it. */
const POINT_REACH = 1;

const grown = (rect: Rect): Rect => [rect[0] - POINT_REACH, rect[1] - POINT_REACH, rect[2] + POINT_REACH, rect[3] + POINT_REACH];

/** A press that moved less than this, in points of the page, both ways is a click. */
const CLICK = 3;

/** Whether a question's card stands over a place of the page's view: on an armed page its body lets a press through (`_scan-book.scss`), and the words under it are hidden. */
function underCard(page: HTMLElement | null, x: number, y: number): boolean {
  return [...(page?.querySelectorAll('.asi-teach-card') ?? [])].some((card) => {
    const bounds = card.getBoundingClientRect();
    return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
  });
}

/**
 * One page of the spread at its size on screen, rendered for it, with what the mode shows over it:
 * the statblocks' boxes (each part of one set in several numbered), their art, the boxes still being
 * read and what teaching the book asks, or the tokens. While a square or a box is to be drawn, a drag
 * on the page draws it (a box's drag begun with Shift is a part); while a value is pointed at, a drag
 * takes the words it touches; while a square is drawn, moved or resized, all of the spread but the
 * square is dimmed.
 */
export function PageView({ page, width, height, scale, base, deferRenderMs = 0, slotFallback, onEmptyPress }: PageSlot): React.JSX.Element {
  const job = useBookSession();
  const draft = useDraft();
  const { viewer, dispatch, drawn, words: wordCache } = useBookView();
  const fixes = useFixActions();
  const bitmap = usePageRender(page, scale, base, deferRenderMs, slotFallback)?.bitmap ?? null;
  const box = useRef<HTMLDivElement>(null);
  /** Whether the press under way began on a question's card. */
  const onCard = useRef(false);
  const size = job.document.pageSize(page);
  const adding = useExtractionState((state) => state.adding);
  const { tool } = viewer;
  const drawing = tool.kind !== 'browse';
  const drag = tool.kind !== 'browse' && tool.drag?.page === page ? tool.drag : null;
  // A statblock's box and a pointing are as the user draws them; art and tokens are square.
  const shape = tool.kind === 'box' || tool.kind === 'point' ? rectFrom : squareFrom;
  const words = usePageWords(wordCache, page, tool.kind === 'point');
  const pointedStatblock = tool.kind === 'point' ? draft.statblocks.find((each) => each.id === tool.statblockId) ?? null : null;
  const label = useTemplateFields(pointedStatblock).find((field) => tool.kind === 'point' && field.key === tool.key)?.label;
  const pointed = drag && tool.kind === 'point' ? withoutLabel(pointedWords(words ?? [], page, grown(rectFrom(drag.origin, drag.to, size))), page, label) : null;
  const chip = pointed && pointedStatblock && tool.kind === 'point' ? chipText(pointed, words ?? [], regionOf(pointedStatblock, tool.key), pointedStatblock.read[tool.key]) : '';
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = box.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const finish = (event: React.PointerEvent): void => {
    if (!drag) return;
    const rect = shape(drag.origin, pointAt(event), size);
    if (tool.kind === 'point') {
      point(tool.statblockId, tool.key, pointedWords(words ?? [], page, grown(rect)), rect, onCard.current && rect[2] - rect[0] < CLICK && rect[3] - rect[1] < CLICK);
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
   * word takes none, and neither does a click on a card (`hidden`): only a drag begun there, however short, means the
   * words under it.
   */
  const point = (statblockId: string, key: string, taken: Pointed, rect: Rect, hidden: boolean): void => {
    const statblock = draft.statblocks.find((each) => each.id === statblockId);
    const small = rect[2] - rect[0] < LEAST_SIDE && rect[3] - rect[1] < LEAST_SIDE;
    if (!statblock || hidden || (small && taken.words.length === 0)) {
      dispatch({ type: 'cancel' });
      return;
    }
    const followUp = fixes.pointed(statblock, key, taken);
    dispatch({ type: 'dragEnd' });
    if (followUp) dispatch({ type: 'card', card: { statblockId, key, followUp } });
  };
  const parts = viewer.mode === 'statblocks' ? partsOn(draft.statblocks, page) : [];
  const { edit } = viewer;
  const cropping = drag && tool.kind === 'crop' ? squareFrom(drag.origin, drag.to, size) : null;
  const square = cropping ?? (edit?.page === page ? editBox(edit.rect, edit.grip, edit.from, edit.to, size) : null);
  const squareInSpread = (tool.kind === 'crop' && tool.drag !== null) || edit !== null;
  const highlight = useFieldHighlight(page);
  return (
    <div
      ref={box}
      className="asi-book-page"
      style={{ width, height }}
      data-drawing={drawing ? tool.kind : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        if (!drawing) {
          if (event.target === event.currentTarget) onEmptyPress(event);
          return;
        }
        event.preventDefault();
        onCard.current = underCard(box.current, event.clientX, event.clientY);
        event.currentTarget.setPointerCapture(event.pointerId);
        dispatch({ type: 'dragStart', page, at: pointAt(event), shift: event.shiftKey });
      }}
      onPointerMove={(event) => {
        if (drag) dispatch({ type: 'dragMove', at: pointAt(event) });
      }}
      onPointerUp={finish}
      onPointerCancel={() => dispatch({ type: 'cancel' })}
    >
      {!bitmap && <Skeleton className="asi-book-page__placeholder" live />}
      <BitmapCanvas bitmap={bitmap} className="asi-book-page__canvas asi-region__canvas" label={t('book.pageLabel', { page: page + 1 })} />
      {parts.map((part) => <StatblockBox key={`${part.statblock.id}-${part.number ?? 1}`} statblock={part.statblock} rect={part.rect} page={size} main={part.main} part={part.number} />)}
      <FieldHighlight rects={highlight} page={size} />
      {viewer.mode === 'statblocks' && draft.statblocks.flatMap((statblock) => (statblock.art?.kind === 'crop' && statblock.art.crop.page === page ? [<ArtMark key={`art-${statblock.id}`} statblock={statblock} crop={statblock.art.crop} page={size} />] : []))}
      {viewer.mode === 'statblocks' && adding.filter((box) => box.page === page).map((box) => <ReadingBox key={box.key} rect={box.rect} page={size} />)}
      {viewer.mode === 'tokens' && draft.tokens.filter((token) => token.crop.page === page).map((token) => <TokenBox key={token.id} token={token} page={size} />)}
      <TeachOverlay page={page} size={size} />
      {drag && tool.kind === 'box' && <BoxPreview rect={rectFrom(drag.origin, drag.to, size)} page={size} />}
      {drag && pointed && <PointPreview drag={rectFrom(drag.origin, drag.to, size)} pointed={pointed} text={chip} page={size} />}
      <SquareDim rect={square} active={squareInSpread} page={size} />
      {cropping && <CropPreview rect={cropping} page={size} />}
    </div>
  );
}
