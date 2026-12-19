import React, { useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePrefersReducedMotion } from '../ui/common/usePrefersReducedMotion';
import { RESIZE_EDGES, type ResizeEdge } from './panelGeometry';
import { frameVariants } from './panelMotion';
import type { PanelRecord } from './panelPlace';
import { dragHandleAt, followMove, followResize } from './panelPointer';
import { PanelButtons } from './PanelButtons';
import { useAfterFirstFrame } from './useAfterFirstFrame';
import type { PanelActions } from './PanelLayerView';
import { usePanelIdle } from './usePanelIdle';
import { useWindowControlsRoom } from './useWindowControlsRoom';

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
 * do (reduced motion: a fade), fades into the stash, and stays mounted while it leaves, letting presses through at once.
 * Where its book's flight carries it, it only fades, and the flight moves it.
 */
export function PanelFrame({ panel, depth, modal, actions }: PanelFrameProps): React.JSX.Element {
  const reduced = usePrefersReducedMotion();
  const flown = panel.flight !== undefined;
  const { id, place, mode, rect, busy } = panel;
  const shaped = mode === 'floating' && !!panel.shaping?.shape;
  const variants = useMemo(() => frameVariants(reduced, flown, shaped), [reduced, flown, shaped]);
  const frame = useRef<HTMLDivElement>(null);
  // Its buttons, hidden while its book flies, mount after the frame the flight sets out in.
  const buttons = useAfterFirstFrame(flown, frame);
  const clearWindowControls = useWindowControlsRoom(frame, `${place}:${mode}:${rect.x},${rect.y},${rect.width}`);
  const idle = usePanelIdle(frame, place === 'floating' && shaped);
  const idleMark = idle ? '' : undefined;
  // Stashed, it is hidden and kept only for its page's state: to Atlas and to a screen reader no dialog stands there.
  const dialog = place === 'stashed' ? {} : { role: 'dialog', 'aria-modal': modal, 'aria-label': panel.label };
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
    <AnimatePresence onExitComplete={() => actions.finished(id)}>
      {place !== 'closing' && (
        <motion.div
          key="panel"
          ref={frame}
          className="asi-panel"
          data-place={place}
          data-mode={mode}
          data-idle={idleMark}
          data-shaped={shaped || undefined}
          data-flying={panel.flight === 'flying' || undefined}
          data-window={popOut ? '' : undefined}
          {...dialog}
          inert={place === 'stashed'}
          variants={variants}
          initial="hidden"
          animate={place === 'stashed' ? 'stashed' : 'visible'}
          exit="exit"
          onAnimationComplete={clearWindowControls}
          style={{ zIndex: depth, ...(mode === 'floating' && { left: rect.x, top: rect.y, width: rect.width, height: rect.height }) }}
          onPointerDownCapture={onPressCapture}
          onFocusCapture={() => actions.front(id)}
          onPointerDown={onPointerDown}
          onDoubleClick={onDoubleClick}
        >
          {/* While its book flies in, nothing of its page takes a press or a key: a press there does nothing. */}
          <div ref={actions.hostRef(id)} className="asi-panel__host" data-atlas-panel={mode} data-atlas-panel-idle={idleMark} tabIndex={-1} inert={panel.flight === 'flying'} />
          {buttons && <PanelButtons mode={mode} disabled={busy} onPlace={(event) => actions.place(id, event)} {...(popOut && { onWindow: popOut })} />}
          {place === 'floating' && !busy && RESIZE_EDGES.map((edge) => (
            <div key={edge} className="asi-panel__edge" data-edge={edge} aria-hidden="true" onPointerDown={onResize(edge)} />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
