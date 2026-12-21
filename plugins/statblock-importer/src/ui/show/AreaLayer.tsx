import React, { useRef } from 'react';
import type { Rect } from '../../geometry/rect';
import { editBox } from '../../read/boxEdit';
import type { PagePicture } from '../../read/pagePictures';
import { pointIn, rectFrom, type PagePoint } from '../../read/spreads';
import { BoxFrame } from '../read/BoxFrame';
import { placed, type PageSize } from '../read/placed';
import { BoxPreview, SquareDim } from '../scan/book/PageOverlays';
import type { ShowAction, ShowState } from './showState';
import { usePicturePress } from './usePicturePress';

/** A drag shorter than this many CSS pixels either way draws no box. */
const LEAST_DRAG_PX = 8;
/** CSS pixels between the box and its anchored control, and between the control and the surface's edge. */
const GAP_PX = 8;

export type AnchorPlace = 'below' | 'above' | 'inside';

/**
 * Where a control stands by its box: centred under it, over it where the container ends too soon below, and inside its
 * foot where the box takes the container's height; moved aside as far as keeps it inside the container.
 */
export function placeOf(control: DOMRect, box: DOMRect, container: DOMRect): { place: AnchorPlace; shift: number } {
  const room = control.height + GAP_PX * 2;
  const place: AnchorPlace = container.bottom - box.bottom >= room ? 'below' : box.top - container.top >= room ? 'above' : 'inside';
  const centre = box.left + box.width / 2;
  const least = container.left + GAP_PX + control.width / 2;
  const most = container.right - GAP_PX - control.width / 2;
  return { place, shift: least > most ? 0 : Math.min(most, Math.max(least, centre)) - centre };
}

export interface AreaLayerProps<T extends PagePicture = PagePicture> {
  /** Surface identifier matching `state.page` (a page number, or a shared spread surface key). */
  readonly surfaceKey: number;
  readonly size: PageSize;
  readonly state: ShowState;
  readonly dispatch: React.Dispatch<ShowAction>;
  readonly pictures: readonly T[];
  readonly onPickPicture: (picture: T) => void;
  /** Optional predicate rejecting boxes that cover no captureable content (e.g. empty spread margin). */
  readonly acceptRect?: (rect: Rect) => boolean;
  /** Optional faint dashed frame marking a previously shown region. */
  readonly shownRect?: Rect | null;
  readonly layerClassName?: string;
  readonly areaClassName?: string;
  /** Action bar / popover rendered inside `BoxFrame` while the box is settled (not actively held). */
  readonly children?: React.ReactNode;
}

/**
 * Shared interactive selection layer for reader capture tools (Show to players and Create Map): highlights embedded PDF
 * images on hover, handles click-to-pick vs drag-to-draw, renders the dim + resizable `BoxFrame`, and hosts tool-owned
 * confirmation controls inside the frame.
 */
export function AreaLayer<T extends PagePicture = PagePicture>({
  surfaceKey,
  size,
  state,
  dispatch,
  pictures,
  onPickPicture,
  acceptRect,
  shownRect = null,
  layerClassName = 'asi-show-layer',
  areaClassName = 'asi-show-area',
  children,
}: AreaLayerProps<T>): React.JSX.Element {
  const layer = useRef<HTMLDivElement>(null);
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = layer.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const drawing = state.kind === 'drawing' && state.page === surfaceKey ? rectFrom(state.origin, state.to, size) : null;
  const boxed = (state.kind === 'boxed' || state.kind === 'showing') && state.page === surfaceKey ? state : null;
  const held = state.kind === 'boxed' ? state.held : null;
  const press = usePicturePress(pictures, state.kind === 'none', onPickPicture, (from, to) => {
    dispatch({ type: 'start', page: surfaceKey, at: from });
    dispatch({ type: 'drag', at: to });
  });
  const hole = drawing ?? (boxed ? (held ? editBox(boxed.rect, held.grip, held.from, held.to, size, 'free') : boxed.rect) : null);
  return (
    <div
      ref={layer}
      className={`asi-reader-tool__layer ${layerClassName}`}
      data-drawing="box"
      data-over-picture={press.over ? '' : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = pointAt(event);
        if (!press.down(event, at)) dispatch({ type: 'start', page: surfaceKey, at });
      }}
      onPointerMove={(event) => {
        const at = pointAt(event);
        if (!press.move(event, at)) dispatch({ type: 'drag', at });
      }}
      onPointerLeave={press.leave}
      onPointerUp={(event) => {
        if (press.up()) return;
        const width = layer.current?.getBoundingClientRect().width ?? 0;
        dispatch({
          type: 'release',
          at: pointAt(event),
          size,
          least: width > 0 ? (LEAST_DRAG_PX * size.width) / width : Infinity,
          ...(acceptRect && { accept: acceptRect }),
        });
      }}
      onPointerCancel={() => {
        press.cancel();
        dispatch({ type: 'drop' });
      }}
    >
      <SquareDim rect={hole} active={state.kind !== 'none'} page={size} />
      {shownRect && <div className="asi-show-shown" style={placed(shownRect, size)} aria-hidden="true" />}
      {press.over && <div className="asi-show-picture" data-pressed={press.pressed || undefined} style={placed(press.over.rect, size)} aria-hidden="true" />}
      {drawing && <BoxPreview rect={drawing} page={size} />}
      {boxed && (
        <BoxFrame
          rect={boxed.rect}
          size={size}
          shape="free"
          held={held}
          className={areaClassName}
          onHold={(grip, at) => dispatch({ type: 'hold', grip, at })}
          onMove={(at) => dispatch({ type: 'move', at })}
          onLetGo={(rect) => dispatch({ type: 'letGo', rect, ...(acceptRect && { accept: acceptRect }) })}
          onCancel={() => dispatch({ type: 'drop' })}
        >
          {!held && children}
        </BoxFrame>
      )}
    </div>
  );
}
