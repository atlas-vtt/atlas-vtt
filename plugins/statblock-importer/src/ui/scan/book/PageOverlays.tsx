import React, { useLayoutEffect, useRef } from 'react';
import { Check, TriangleAlert, X } from 'lucide-react';
import type { Rect } from '../../../geometry/rect';
import { t } from '../../../i18n';
import type { Crop, DraftArt, DraftStatblock, DraftToken } from '../../../scanJob/book/bookDraft';
import { shownDoubts } from '../../../scanJob/book/doubts';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { Button, LabelTooltip } from '../../common/primitives';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useBookView } from './BookContext';
import { placed, type PageSize } from '../../read/placed';
import { RingPreview } from './RingPreview';
import { SquareFrame } from './SquareFrame';
import { useStatblocksInView } from './shownStatblock';
import { useArtSrc } from './useBookArt';
import { useBoxMenu } from './useBoxMenu';
import { useClearOfStatus } from './clearOfStatus';

/** What is drawn over a page: statblock boxes, art squares, token squares, boxes being read, the square or box being drawn. */

/** A statblock's art at its box's corner, so the pages tell which statblock has which picture. */
function BoxArt({ art }: { art: DraftArt }): React.JSX.Element {
  const src = useArtSrc(art);
  return <span className="asi-book-box__art" aria-hidden="true">{src && <img src={src} alt="" draggable={false} decoding="async" />}</span>;
}

/**
 * A statblock's printed box (or the frame it runs on in): a click ticks or unticks it, hovering
 * lights it and shows its statblock in the strip (the box stays marked while the strip shows it), a
 * right-click offers its doubts, its template and its art (`boxMenu`), and the box itself (not the
 * frame it runs on in) offers to crop its art from the page, or remove it, and shows it. A statblock
 * set in several parts numbers each; one the last fix changed carries a dot until it is shown.
 */
export function StatblockBox({ statblock, rect, page, main, part = null }: { statblock: DraftStatblock; rect: Rect; page: PageSize; main: boolean; part?: number | null }): React.JSX.Element {
  const work = useBookWork();
  const { viewer, dispatch } = useBookView();
  const openMenu = useBoxMenu(statblock);
  const name = statblockName(statblock) ?? t('scan.unnamed');
  const { id } = statblock;
  const art = main ? statblock.art : null;
  const shown = useStatblocksInView().shown?.id === id;
  const doubts = main ? shownDoubts(statblock).length : 0;
  const changed = useExtractionState((state) => main && (state.teach.result?.unseen.includes(id) ?? false));
  const actions = useRef<HTMLDivElement>(null);
  const drop = useClearOfStatus(actions, main && viewer.hovered === id);
  return (
    <div
      className="asi-book-box"
      style={placed(rect, page)}
      data-included={statblock.included || undefined}
      data-hovered={viewer.hovered === id || undefined}
      data-shown={shown || undefined}
      data-art={art ? true : undefined}
      onPointerEnter={() => dispatch({ type: 'hover', id })}
      onPointerLeave={() => dispatch({ type: 'hover', id: null })}
      onContextMenu={openMenu}
    >
      <button type="button" className="asi-book-box__toggle" aria-pressed={statblock.included} aria-label={t('book.box.keep', { name })} onClick={() => work.book.edit({ type: 'toggle', id })}>
        <span className="asi-book-box__tick" aria-hidden="true">{statblock.included && <Check />}</span>
      </button>
      {doubts > 0 && (
        <span className="asi-book-box__doubt">
          <TriangleAlert aria-hidden />
          <span className="asi-visually-hidden">{t('book.doubts', { count: doubts })}</span>
        </span>
      )}
      {changed && (
        <span className="asi-book-box__changed">
          <span className="asi-visually-hidden">{t('fix.changedMark')}</span>
        </span>
      )}
      {art && <BoxArt art={art} />}
      {part !== null && <span className="asi-book-box__part" aria-hidden="true">{part}</span>}
      {main && (
        <div ref={actions} className="asi-book-box__actions" style={drop > 0 ? { '--asi-actions-drop': `${drop}px` } as React.CSSProperties : undefined}>
          <Button type="button" variant="secondary" size="sm" onClick={() => dispatch({ type: 'pickArt', statblockId: id })}>{t('book.pickArt')}</Button>
          {statblock.art && <Button type="button" variant="secondary" size="sm" onClick={() => work.book.edit({ type: 'setArt', id, art: null })}>{t('book.removeArt')}</Button>}
        </div>
      )}
    </div>
  );
}

/** The square a statblock's art is cropped from, as the token's circle within it; it is moved and resized while browsing, and lights its statblock. */
export function ArtMark({ statblock, crop, page }: { statblock: DraftStatblock; crop: Crop; page: PageSize }): React.JSX.Element {
  const work = useBookWork();
  const { viewer, dispatch } = useBookView();
  const { id } = statblock;
  return (
    <SquareFrame
      of={{ kind: 'art', statblockId: id }}
      page={crop.page}
      rect={crop.rect}
      size={page}
      className="asi-book-art"
      hovered={viewer.hovered === id}
      onHover={(inside) => dispatch({ type: 'hover', id: inside ? id : null })}
      onCommit={(rect) => work.book.edit({ type: 'setArt', id, art: { kind: 'crop', crop: { page: crop.page, rect } } })}
    />
  );
}

/** A token's square on its page, with its name and the way to remove it; it is moved and resized. */
export function TokenBox({ token, page }: { token: DraftToken; page: PageSize }): React.JSX.Element {
  const work = useBookWork();
  const remove = t('book.token.remove');
  return (
    <SquareFrame
      of={{ kind: 'token', id: token.id }}
      page={token.crop.page}
      rect={token.crop.rect}
      size={page}
      className="asi-book-token"
      onCommit={(rect) => work.book.edit({ type: 'moveToken', id: token.id, rect })}
    >
      <span className="asi-book-token__name">{token.name}</span>
      <LabelTooltip label={remove}>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          className="asi-book-token__remove"
          aria-label={remove}
          // A press here removes the token: it starts no square and moves none.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => work.book.edit({ type: 'removeToken', id: token.id })}
        >
          <X aria-hidden />
        </Button>
      </LabelTooltip>
    </SquareFrame>
  );
}

/** The square being drawn, with the circle a token takes of it in Atlas's ring. */
export function CropPreview({ rect, page }: { rect: Rect; page: PageSize }): React.JSX.Element {
  return <div className="asi-book-crop" style={placed(rect, page)} aria-hidden="true"><RingPreview /></div>;
}

/**
 * The page dimmed while a square of the spread is drawn, moved or resized (`active`), so the crop
 * shows as it will be: beyond the square where it is on this page (`rect`), else whole. It fades in
 * and out, and keeps how it was while it fades out: the hole and the whole page are set by hand,
 * never by a render that has no square.
 */
export function SquareDim({ rect, active, page }: { rect: Rect | null; active: boolean; page: PageSize }): React.JSX.Element {
  const dim = useRef<HTMLDivElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active) return;
    dim.current?.toggleAttribute('data-whole', !rect);
    if (rect && hole.current) Object.assign(hole.current.style, placed(rect, page));
  }, [active, rect, page]);
  return (
    <div ref={dim} className="asi-book-dim" data-active={active || undefined} aria-hidden="true">
      <div ref={hole} className="asi-book-dim__hole" />
    </div>
  );
}

/** Where the value pointed at in the strip was read on the page, lit as a marker would. */
export function FieldHighlight({ rects, page }: { rects: readonly Rect[]; page: PageSize }): React.JSX.Element {
  return <>{rects.map((rect, index) => <div key={index} className="asi-book-field-highlight" style={placed(rect, page)} aria-hidden="true" />)}</>;
}

/** A statblock's box being drawn. */
export function BoxPreview({ rect, page }: { rect: Rect; page: PageSize }): React.JSX.Element {
  return <div className="asi-book-drawn-box" style={placed(rect, page)} aria-hidden="true" />;
}

/** A box drawn around a statblock while it is read. */
export function ReadingBox({ rect, page }: { rect: Rect; page: PageSize }): React.JSX.Element {
  return (
    <div className="asi-book-drawn-box asi-book-drawn-box--reading" style={placed(rect, page)} role="status">
      <span className="asi-book-drawn-box__label">{t('book.boxReading')}</span>
    </div>
  );
}
