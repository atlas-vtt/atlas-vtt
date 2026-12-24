import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../host/portalHost';
import { handledByAnotherControl } from '../keyboard/tooltipEscape';
import { keepTabWithin } from '../packages/components/primitives/tabStops';
import { TooltipProvider } from '../packages/components/primitives/tooltip';

/** What the panel stands beside: an element (a button), or a point (where a menu was opened). */
export type PanelAnchor = HTMLElement | { readonly x: number; readonly y: number; readonly doc: Document };

const MARGIN = 8;
/** Layers that open from the panel or over it (a ring's menu, a confirmation, a vault picker): their keys and presses are theirs. */
const OTHER_LAYERS = '[role="menu"], .atlas-text-dialog-backdrop, .modal-container';
const GAP = 12;

function anchorRect(anchor: PanelAnchor): { left: number; right: number; top: number; bottom: number } {
  if ('getBoundingClientRect' in anchor) return anchor.getBoundingClientRect();
  return { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
}

/** Beside the anchor, on its right where there is room, else its left; as high as the room lets it stand near it. */
function placeBeside(anchor: PanelAnchor, size: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const box = anchorRect(anchor);
  let left = box.right + GAP;
  if (left + size.width > view.width - MARGIN) left = box.left - size.width - GAP;
  if (left < MARGIN) left = Math.max(MARGIN, view.width - size.width - MARGIN);
  const top = Math.max(MARGIN, Math.min(box.top - size.height / 3, view.height - size.height - MARGIN));
  return { left, top };
}

interface RingPopoverProps {
  anchor: PanelAnchor;
  onClose: () => void;
  /** Names the panel for assistive technology. */
  label: string;
  children: React.ReactNode;
}

/**
 * The ring panel's floating surface, beside what opened it and over every dialog. Escape (one no
 * control of the panel used) or a press outside it closes it; a press on what opened it is left to
 * that, which closes it by itself.
 */
export function RingPopover({ anchor, onClose, label, children }: RingPopoverProps): React.JSX.Element {
  const doc = 'getBoundingClientRect' in anchor ? anchor.ownerDocument : anchor.doc;
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const element = panel.current;
    const win = doc.defaultView;
    if (!element || !win) return undefined;
    const update = (): void => setPlace(placeBeside(anchor, { width: element.offsetWidth, height: element.offsetHeight }, { width: win.innerWidth, height: win.innerHeight }));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    win.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      win.removeEventListener('resize', update);
    };
  }, [anchor, doc]);

  useEffect(() => {
    const win = doc.defaultView;
    if (!win) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || handledByAnotherControl(event)) return;
      const target = event.target as Element | null;
      // Another layer's key (a ring's menu, a confirmation, a picker), or the name being typed, which Escape only stops.
      if (target?.closest?.(OTHER_LAYERS) || target?.closest?.('.atlas-ring-tile__rename')) return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };
    const onPress = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (!target || panel.current?.contains(target)) return;
      if ((target as Element).closest?.(OTHER_LAYERS)) return;
      if ('contains' in anchor && anchor.contains(target)) return;
      close.current();
    };
    win.addEventListener('keydown', onKey, true);
    doc.addEventListener('pointerdown', onPress, true);
    return () => {
      win.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('pointerdown', onPress, true);
    };
  }, [anchor, doc]);

  return createPortal(
    <div className="atlas-vtt-plugin atlas-ring-popover-scope">
      <TooltipProvider delayDuration={300}>
        <div
          ref={panel}
          role="dialog"
          aria-label={label}
          className="atlas-ring-popover"
          onKeyDown={(event) => { if (panel.current) keepTabWithin(panel.current, event.nativeEvent); }}
          style={place ? { left: place.left, top: place.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          {children}
        </div>
      </TooltipProvider>
    </div>,
    portalHost(doc),
  );
}
