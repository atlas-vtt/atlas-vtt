import React from 'react';
import type { Rect } from '../../../geometry/rect';
import { BoxFrame } from '../../read/BoxFrame';
import type { PageSize } from '../../read/placed';
import { useBookView } from './BookContext';
import { RingPreview } from './RingPreview';
import { sameOwner, type SquareOwner } from './viewerState';

interface SquareFrameProps {
  readonly of: SquareOwner;
  readonly page: number;
  readonly rect: Rect;
  readonly size: PageSize;
  readonly className: string;
  readonly hovered?: boolean;
  /** The pointer came onto it (`true`) or left it. */
  readonly onHover?: (inside: boolean) => void;
  /** The square as it was let go, where it changed. */
  readonly onCommit: (rect: Rect) => void;
  readonly children?: React.ReactNode;
}

/**
 * A square on a page, as a circle in it in Atlas's token ring, moved and resized as a box is (`BoxFrame`), held in the
 * book view's state; Escape (the book's `cancel`) puts it back.
 */
export function SquareFrame({ of, page, rect, size, className, hovered, onHover, onCommit, children }: SquareFrameProps): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const edit = viewer.edit && viewer.edit.page === page && sameOwner(viewer.edit.of, of) ? viewer.edit : null;
  return (
    <BoxFrame
      rect={rect}
      size={size}
      shape="square"
      held={edit}
      className={className}
      {...(hovered !== undefined && { hovered })}
      {...(onHover && { onHover })}
      onHold={(grip, at) => dispatch({ type: 'editStart', of, page, grip, rect, at })}
      onMove={(at) => dispatch({ type: 'editMove', at })}
      onLetGo={(next) => {
        if (next) onCommit(next);
        dispatch({ type: 'editEnd' });
      }}
      onCancel={() => dispatch({ type: 'cancel' })}
    >
      <RingPreview />
      {children}
    </BoxFrame>
  );
}
