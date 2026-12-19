import React, { useEffect, useRef } from 'react';
import { t } from '../../i18n';
import { editBox } from '../../read/boxEdit';
import { pointIn, rectFrom, type PagePoint } from '../../read/spreads';
import { Button } from '../common/primitives';
import { useBookSession } from '../panel/PanelContext';
import { BoxFrame } from '../read/BoxFrame';
import { BoxPreview, SquareDim } from '../scan/book/PageOverlays';
import { useShowWork } from './showWork';

/** A drag shorter than this many CSS pixels either way draws no box. */
const LEAST_DRAG_PX = 8;
/** Below a box reaching this far down its page there is no room for its button, which stands inside it. */
const FOOT = 0.94;

/** The box's button, which takes the focus as the box is drawn or let go, so Enter shows it. */
function ShowButton({ busy, inside, onShow }: { busy: boolean; inside: boolean; onShow: () => void }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy) button.current?.focus({ preventScroll: true });
  }, [busy]);
  return (
    <Button
      ref={button}
      type="button"
      variant="default"
      size="sm"
      className="asi-show-area__show"
      data-inside={inside || undefined}
      aria-busy={busy || undefined}
      disabled={busy}
      // A press here shows the box: it starts no box and moves none.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onShow}
    >
      {t('reader.show.confirm')}
    </Button>
  );
}

/**
 * The show tool over one page of the reader: a drag draws the box to show, kept on the page; the box is moved and
 * resized by its middle and corners, with its button at its foot; the rest of the spread is dimmed around it.
 */
export function ShowLayer({ page }: { page: number }): React.JSX.Element {
  const size = useBookSession().document.pageSize(page);
  const { state, dispatch, show } = useShowWork();
  const layer = useRef<HTMLDivElement>(null);
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = layer.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const drawing = state.kind === 'drawing' && state.page === page ? rectFrom(state.origin, state.to, size) : null;
  const boxed = (state.kind === 'boxed' || state.kind === 'showing') && state.page === page ? state : null;
  const held = state.kind === 'boxed' ? state.held : null;
  const hole = drawing ?? (boxed ? (held ? editBox(boxed.rect, held.grip, held.from, held.to, size, 'free') : boxed.rect) : null);
  return (
    <div
      ref={layer}
      className="asi-reader-tool__layer asi-show-layer"
      data-drawing="box"
      // The reducer takes what the state is ready for, so a move or a release follows the press however fast it comes.
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dispatch({ type: 'start', page, at: pointAt(event) });
      }}
      onPointerMove={(event) => dispatch({ type: 'drag', at: pointAt(event) })}
      onPointerUp={(event) => {
        const width = layer.current?.getBoundingClientRect().width ?? 0;
        dispatch({ type: 'release', at: pointAt(event), size, least: width > 0 ? (LEAST_DRAG_PX * size.width) / width : Infinity });
      }}
      onPointerCancel={() => dispatch({ type: 'drop' })}
    >
      <SquareDim rect={hole} active={state.kind !== 'none'} page={size} />
      {drawing && <BoxPreview rect={drawing} page={size} />}
      {boxed && (
        <BoxFrame
          rect={boxed.rect}
          size={size}
          shape="free"
          held={held}
          className="asi-show-area"
          onHold={(grip, at) => dispatch({ type: 'hold', grip, at })}
          onMove={(at) => dispatch({ type: 'move', at })}
          onLetGo={(rect) => dispatch({ type: 'letGo', rect })}
          onCancel={() => dispatch({ type: 'drop' })}
        >
          {!held && <ShowButton busy={state.kind === 'showing'} inside={boxed.rect[3] > size.height * FOOT} onShow={show} />}
        </BoxFrame>
      )}
    </div>
  );
}
