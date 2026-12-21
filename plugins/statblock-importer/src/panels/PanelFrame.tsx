import React, { useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import { usePrefersReducedMotion } from '../ui/common/usePrefersReducedMotion';
import { RESIZE_EDGES, type ResizeEdge } from './panelGeometry';
import { frameVariants } from './panelMotion';
import type { PanelRecord } from './panelPlace';
import { dragHandleAt, followMove, followResize } from './panelPointer';
import { PanelButtons } from './PanelButtons';
import { useAfterFirstFrame } from './useAfterFirstFrame';
import type { PanelActions } from './PanelLayerView';
import { useWindowControlsRoom } from './useWindowControlsRoom';
import { useZenBars } from './useZenBars';

interface PanelFrameProps {
  readonly panel: PanelRecord;
  /** Its depth among the layer's panels and stash (`layerDepths`). */
  readonly depth: number;
  /** Whether it is a modal layer now (`isModal`). */
  readonly modal: boolean;
  readonly actions: PanelActions;
}

/** The page's host in a panel: the element its drag handles and controls are looked for in. */
const hostOf = (frame: HTMLElement): HTMLElement | null => frame.querySelector<HTMLElement>(':scope > .asi-panel__host');

/**
 * One book's panel: the page's host, the buttons at its top right and, while it floats, its edges to resize it by; held
 * busy by its page, its buttons are disabled and it neither moves nor resizes. It rises and fades in as Atlas's dialogs
 * do (reduced motion: a fade), fades into the stash, and leaves as they do from where it stands, inert from the moment
 * it is closed: the panels and the map under it take presses at once, its page none. Where its book's flight carries
 * it, it only fades, and the flight moves it.
 */
export const PanelFrame = React.memo(function PanelFrame({ panel, depth, modal, actions }: PanelFrameProps): React.JSX.Element {
  const reduced = usePrefersReducedMotion();
  const flown = panel.flight !== undefined;
  const { id, place, mode, rect, busy } = panel;
  const shaped = mode === 'floating' && !!panel.shaping?.shape;
  const variants = useMemo(() => frameVariants(reduced, flown, shaped), [reduced, flown, shaped]);
  const frame = useRef<HTMLDivElement>(null);
  // Its buttons, hidden while its book flies, mount after the frame the flight sets out in.
  const buttons = useAfterFirstFrame(flown, frame);
  const clearWindowControls = useWindowControlsRoom(frame, `${place}:${mode}:${rect.x},${rect.y},${rect.width}`);
  const liveBars = useZenBars(frame, place === 'floating' && shaped);
  // While leaving, a Zen panel keeps the bars it showed so hidden bars never flash back in during its exit.
  const keptBars = useRef<string | null>(null);
  if (place !== 'closing') keptBars.current = liveBars;
  const bars = place === 'closing' ? keptBars.current : liveBars;
  // Idle: in Zen mode with no bar shown; otherwise the bars shown, by name.
  const idleMark = bars === '' ? '' : undefined;
  const showsMark = bars || undefined;
  // Stashed, it is hidden and kept only for its page's state, and closing it is leaving: to Atlas and to a screen reader no dialog stands there.
  const away = place === 'stashed' || place === 'closing';
  const dialog = away ? {} : { role: 'dialog', 'aria-modal': modal, 'aria-label': panel.label };
  const popOut = actions.popOut(id);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    const host = hostOf(event.currentTarget);
    if (event.button !== 0 || place !== 'floating' || busy || !host || !dragHandleAt(event.target, host)) return;
    followMove(event.currentTarget, event.nativeEvent, rect, actions.frame(), (next) => actions.rect(id, next));
  };
  // A press on the page gives it the focus, and so its keys, also where the page keeps the press from moving the focus.
  const onPressCapture = (event: React.PointerEvent<HTMLDivElement>): void => {
    actions.front(id);
    const host = hostOf(event.currentTarget);
    const doc = event.currentTarget.ownerDocument;
    const win = doc.defaultView;
    if (!host || !win || !(event.target instanceof win.Node) || !host.contains(event.target) || host.contains(doc.activeElement)) return;
    host.focus({ preventScroll: true });
  };
  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const host = hostOf(event.currentTarget);
    if (host && dragHandleAt(event.target, host)) actions.place(id, 'toggleMode');
  };
  const onResize = (edge: ResizeEdge) => (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || !frame.current) return;
    event.preventDefault();
    followResize(frame.current, event.currentTarget, event.nativeEvent, edge, rect, actions.frame(), panel.shaping?.shape ?? null, (next) => actions.rect(id, next));
  };

  return (
    <motion.div
      ref={frame}
      className="asi-panel"
      data-place={place}
      data-mode={mode}
      data-idle={idleMark}
      data-shows={showsMark}
      data-shaped={shaped || undefined}
      data-flying={panel.flight === 'flying' || undefined}
      data-window={popOut ? '' : undefined}
      {...dialog}
      inert={away}
      variants={variants}
      initial="hidden"
      animate={place === 'closing' ? 'exit' : place === 'stashed' ? 'stashed' : 'visible'}
      onAnimationComplete={(done) => (done === 'exit' ? actions.finished(id) : clearWindowControls())}
      style={{ zIndex: depth, ...(mode === 'floating' && { left: rect.x, top: rect.y, width: rect.width, height: rect.height }) }}
      onPointerDownCapture={onPressCapture}
      onFocusCapture={() => actions.front(id)}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      {/* While its book flies in, nothing of its page takes a press or a key: a press there does nothing. */}
      <div ref={actions.hostRef(id)} className="asi-panel__host" data-atlas-panel={mode} data-atlas-panel-idle={idleMark} data-atlas-panel-shows={showsMark} tabIndex={-1} inert={panel.flight === 'flying'} />
      {buttons && <PanelButtons mode={mode} disabled={busy} onPlace={(event) => actions.place(id, event)} {...(popOut && { onWindow: popOut })} />}
      {place === 'floating' && !busy && RESIZE_EDGES.map((edge) => (
        <div key={edge} className="asi-panel__edge" data-edge={edge} aria-hidden="true" onPointerDown={onResize(edge)} />
      ))}
    </motion.div>
  );
});
