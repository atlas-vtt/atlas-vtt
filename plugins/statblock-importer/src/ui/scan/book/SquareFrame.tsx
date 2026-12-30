import React from 'react';
import type { Rect } from '../../../geometry/rect';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { cn } from '../../kit/cn';
import { isOwner, ownerName, point, seek, type CutOwner } from '../../cut/cutStage';
import { SquareFigure } from '../../cut/FigureOutline';
import { useCutStage } from '../../cut/useCut';
import { BoxFrame } from '../../read/BoxFrame';
import type { PageSize } from '../../read/placed';
import { useBookView } from './BookContext';
import type { PagePoint } from '../../../read/spreads';
import { RingPreview } from './RingPreview';
import { sameOwner } from './viewerState';

interface SquareFrameProps {
  readonly of: CutOwner;
  readonly crop: Crop;
  readonly size: PageSize;
  readonly className: string;
  readonly hovered?: boolean;
  /** The pointer came onto it (`true`) or left it. */
  readonly onHover?: (inside: boolean) => void;
  /** The square as it was let go, where it changed. */
  readonly onCommit: (rect: Rect) => void;
  /** A click on it, at a point of its page: another creature may stand in it. */
  readonly onClick?: (at: PagePoint) => void;
  readonly children?: React.ReactNode;
}

/**
 * A square on a page, whose figure's outline shows while it is pointed at, as a circle in it in Atlas's token ring, moved and resized as a box is (`BoxFrame`), held in the
 * book view's state; Escape (the book's `cancel`) puts it back.
 */
export function SquareFrame({ of, crop, size, className, hovered, onHover, onCommit, onClick, children }: SquareFrameProps): React.JSX.Element {
  const { viewer, dispatch, stage } = useBookView();
  const { page, rect } = crop;
  const edit = viewer.edit && viewer.edit.page === page && sameOwner(viewer.edit.of, of) ? viewer.edit : null;
  const lit = useCutStage((state) => of.kind === 'token' && state.lit.includes(of.id));
  const touching = useCutStage((state) => state.touching !== null);
  // Pointed at on its page or in the list, held, or just drawn, it shows all it has; else a page of many tokens stays a page.
  const told = useCutStage((state) => isOwner(state.pointed, of) || (of.kind === 'token' && state.arriving.includes(of.id))) || edit !== null || hovered === true;
  return (
    <BoxFrame
      rect={rect}
      size={size}
      shape="square"
      held={edit}
      className={cn(className, (lit || touching) && 'asi-book-square--away', !told && 'asi-book-square--quiet')}
      {...(hovered !== undefined && { hovered })}
      name={ownerName(of)}
      onHover={(inside) => {
        point(stage, of, inside);
        onHover?.(inside);
      }}
      onHold={(grip, at) => dispatch({ type: 'editStart', of, page, grip, rect, at })}
      onMove={(at) => dispatch({ type: 'editMove', at })}
      onLetGo={(next) => {
        if (!next && edit?.grip === 'move' && edit.from.x === edit.to.x && edit.from.y === edit.to.y) onClick?.(edit.from);
        if (next) {
          seek(stage, of);
          onCommit(next);
        }
        dispatch({ type: 'editEnd' });
      }}
      onCancel={() => dispatch({ type: 'cancel' })}
    >
      <RingPreview />
      <SquareFigure owner={of} crop={crop} held={edit !== null} />
      {children}
    </BoxFrame>
  );
}
