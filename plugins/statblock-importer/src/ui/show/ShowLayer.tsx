import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { editBox } from '../../read/boxEdit';
import { pointIn, rectFrom, type PagePoint } from '../../read/spreads';
import { Button } from '../common/primitives';
import { useBookSession } from '../panel/PanelContext';
import { BoxFrame } from '../read/BoxFrame';
import { BoxPreview, SquareDim } from '../scan/book/PageOverlays';
import { useShowWork } from './showWork';
import { NO_PICTURES } from './usePagePictures';
import { usePicturePress } from './usePicturePress';
import { placed } from '../read/placed';

/** A drag shorter than this many CSS pixels either way draws no box. */
const LEAST_DRAG_PX = 8;
/** CSS pixels between the box and its button, and between the button and the page's edge. */
const GAP_PX = 8;

type Place = 'below' | 'above' | 'inside';

/**
 * Where the button stands by its box: centred under it, over it where the page ends too soon below, and inside its
 * foot where the box takes the page's height; moved aside as far as keeps it on the page.
 */
function placeOf(button: DOMRect, box: DOMRect, page: DOMRect): { place: Place; shift: number } {
  const room = button.height + GAP_PX * 2;
  const place = page.bottom - box.bottom >= room ? 'below' : box.top - page.top >= room ? 'above' : 'inside';
  const centre = box.left + box.width / 2;
  const least = page.left + GAP_PX + button.width / 2;
  const most = page.right - GAP_PX - button.width / 2;
  return { place, shift: least > most ? 0 : Math.min(most, Math.max(least, centre)) - centre };
}

/** The box's button, which takes the focus as the box is drawn or let go, so Enter shows it. */
function ShowButton({ busy, onShow }: { busy: boolean; onShow: () => void }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ place: Place; shift: number }>({ place: 'below', shift: 0 });
  useEffect(() => {
    if (!busy) button.current?.focus({ preventScroll: true });
  }, [busy]);
  // Measured before it is painted, each time it is drawn: the box is let go in a new place, or the page is resized.
  useLayoutEffect(() => {
    const own = button.current;
    const box = own?.parentElement;
    const page = own?.closest('.asi-reader-page') ?? own?.closest('.asi-show-layer');
    if (!own || !box || !page) return;
    const next = placeOf(own.getBoundingClientRect(), box.getBoundingClientRect(), page.getBoundingClientRect());
    setAt((now) => (now.place === next.place && Math.abs(now.shift - next.shift) < 0.5 ? now : next));
  });
  return (
    <Button
      ref={button}
      type="button"
      variant="secondary"
      size="sm"
      className="asi-show-area__show"
      data-place={at.place}
      style={{ '--asi-show-shift': `${at.shift}px` } as React.CSSProperties}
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
 * The show tool over one page of the reader: the picture under the pointer is marked, and a press on it shows it; a
 * drag, also one begun on a picture, draws the box to show, kept on the page; the box is moved and resized by its middle
 * and corners, with its button at its foot; the rest of the spread is dimmed around it. The area players are shown
 * now, shown from here, is marked faintly.
 */
export function ShowLayer({ page }: { page: number }): React.JSX.Element {
  const size = useBookSession().document.pageSize(page);
  const { state, dispatch, show, pictures, showPicture, shown } = useShowWork();
  const layer = useRef<HTMLDivElement>(null);
  const pointAt = (event: React.PointerEvent): PagePoint => {
    const bounds = layer.current?.getBoundingClientRect();
    return bounds ? pointIn({ x: event.clientX, y: event.clientY }, bounds, size) : { x: 0, y: 0 };
  };
  const drawing = state.kind === 'drawing' && state.page === page ? rectFrom(state.origin, state.to, size) : null;
  const boxed = (state.kind === 'boxed' || state.kind === 'showing') && state.page === page ? state : null;
  const held = state.kind === 'boxed' ? state.held : null;
  const press = usePicturePress(pictures.get(page) ?? NO_PICTURES, state.kind === 'none', (picture) => showPicture(page, picture), (from, to) => {
    dispatch({ type: 'start', page, at: from });
    dispatch({ type: 'drag', at: to });
  });
  const hole = drawing ?? (boxed ? (held ? editBox(boxed.rect, held.grip, held.from, held.to, size, 'free') : boxed.rect) : null);
  return (
    <div
      ref={layer}
      className="asi-reader-tool__layer asi-show-layer"
      data-drawing="box"
      data-over-picture={press.over ? '' : undefined}
      // The reducer takes what the state is ready for, so a move or a release follows the press however fast it comes.
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = pointAt(event);
        if (!press.down(event, at)) dispatch({ type: 'start', page, at });
      }}
      onPointerMove={(event) => {
        const at = pointAt(event);
        if (!press.move(event, at)) dispatch({ type: 'drag', at });
      }}
      onPointerLeave={press.leave}
      onPointerUp={(event) => {
        if (press.up()) return;
        const width = layer.current?.getBoundingClientRect().width ?? 0;
        dispatch({ type: 'release', at: pointAt(event), size, least: width > 0 ? (LEAST_DRAG_PX * size.width) / width : Infinity });
      }}
      onPointerCancel={() => {
        press.cancel();
        dispatch({ type: 'drop' });
      }}
    >
      <SquareDim rect={hole} active={state.kind !== 'none'} page={size} />
      {shown?.page === page && <div className="asi-show-shown" style={placed(shown.rect, size)} aria-hidden="true" />}
      {press.over && <div className="asi-show-picture" data-pressed={press.pressed || undefined} style={placed(press.over.rect, size)} aria-hidden="true" />}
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
          {!held && <ShowButton busy={state.kind === 'showing'} onShow={show} />}
        </BoxFrame>
      )}
    </div>
  );
}
