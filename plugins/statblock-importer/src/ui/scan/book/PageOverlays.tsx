import React, { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { Rect } from '../../../geometry/rect';
import type { PagePoint } from '../../../read/spreads';
import { TouchUpButton } from '../../cut/CutButtons';
import type { TakeAt } from '../../cut/useTaking';
import { t } from '../../../i18n';
import type { Crop, DraftStatblock, DraftToken } from '../../../scanJob/book/bookDraft';
import { Button, LabelTooltip } from '../../common/primitives';
import { useBookSession } from '../../panel/PanelContext';
import { useBookWork } from '../useExtraction';
import { useBookView } from './BookContext';
import { placed, type PageSize } from '../../read/placed';
import { RingPreview } from './RingPreview';
import { SquareFrame } from './SquareFrame';

/** What is drawn over a page beside the statblocks' frames (`StatblockBox`): art squares, token squares, boxes being read, the square or box being drawn. */

/** The square a statblock's art is cropped from, as the token's circle within it; it is moved and resized while browsing, and lights its statblock. */
export function ArtMark({ statblock, crop, page }: { statblock: DraftStatblock; crop: Crop; page: PageSize }): React.JSX.Element {
  const work = useBookWork();
  const { viewer, dispatch } = useBookView();
  const { id } = statblock;
  return (
    <SquareFrame
      of={{ kind: 'art', statblockId: id }}
      crop={crop}
      size={page}
      className="asi-book-art"
      hovered={viewer.hovered === id}
      onHover={(inside) => dispatch({ type: 'hover', id: inside ? id : null })}
      onCommit={(rect) => work.book.edit({ type: 'setArt', id, art: { kind: 'crop', crop: { ...crop, rect } } })}
    />
  );
}

/** A token's square on its page, with its name and the ways to touch its figure up and to remove it; it is moved and resized. */
export function TokenBox({ token, page, onTake }: { token: DraftToken; page: PageSize; onTake?: TakeAt }): React.JSX.Element {
  const work = useBookWork();
  const session = useBookSession();
  const remove = t('book.token.remove');
  return (
    <SquareFrame
      of={{ kind: 'token', id: token.id }}
      crop={token.crop}
      size={page}
      className="asi-book-token"
      onCommit={(rect) => work.book.edit({ type: 'moveToken', id: token.id, rect })}
      {...(onTake && { onClick: (at: PagePoint) => onTake(at, token.crop.rect) })}
    >
      <span className="asi-book-token__name">{token.name}</span>
      <span className="asi-book-token__acts">
        {session.figures && <TouchUpButton owner={{ kind: 'token', id: token.id }} crop={token.crop} className="asi-book-token__act" />}
        <LabelTooltip label={remove}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="asi-book-token__act asi-book-token__remove"
            aria-label={remove}
            // A press here removes the token: it starts no square and moves none.
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => work.book.edit({ type: 'removeToken', id: token.id })}
          >
            <X aria-hidden />
          </Button>
        </LabelTooltip>
      </span>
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
