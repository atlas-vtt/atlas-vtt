import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../host/portalHost';
import { handledByAnotherControl } from '../keyboard/tooltipEscape';
import { keepTabWithin } from '../packages/components/primitives/tabStops';
import { TooltipProvider } from '../packages/components/primitives/tooltip';

const MARGIN = 8;
/** Layers that open from the panel or over it (a ring's menu, a confirmation, a vault picker): their keys and presses are theirs. */
const OTHER_LAYERS = '[role="menu"], .atlas-text-dialog-backdrop, .modal-container';
const GAP = 12;

/** Beside the anchor, on its right where there is room, else its left; as high as the room lets it stand near it. */
function placeBeside(anchor: HTMLElement, size: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const box = anchor.getBoundingClientRect();
  let left = box.right + GAP;
  if (left + size.width > view.width - MARGIN) left = box.left - size.width - GAP;
  if (left < MARGIN) left = Math.max(MARGIN, view.width - size.width - MARGIN);
  const top = Math.max(MARGIN, Math.min(box.top - size.height / 3, view.height - size.height - MARGIN));
  return { left, top };
}

/** Under the anchor where there is room, else over it, so the line the anchor stands in stays in view; beside it where neither fits. */
function placeClear(anchor: HTMLElement, size: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const box = anchor.getBoundingClientRect();
  const left = Math.max(MARGIN, Math.min(box.left + box.width / 2 - size.width / 2, view.width - size.width - MARGIN));
  if (box.bottom + GAP + size.height <= view.height - MARGIN) return { left, top: box.bottom + GAP };
  if (box.top - GAP - size.height >= MARGIN) return { left, top: box.top - GAP - size.height };
  return placeBeside(anchor, size, view);
}

interface RingPopoverProps {
  /** The button that opened the panel, which stands beside it. */
  anchor: HTMLElement;
  onClose: () => void;
  /** Keeps clear of the line the button stands in, which shows what is chosen, instead of standing beside the button. */
  clearOfLine?: boolean;
  /** Names the panel for assistive technology. */
  label: string;
  children: React.ReactNode;
}

/**
 * The ring panel's floating surface, beside what opened it and over every dialog. Escape (one no
 * control of the panel used) or a press outside it closes it; a press on what opened it is left to
 * that, which closes it by itself.
 */
export function RingPopover({ anchor, onClose, clearOfLine = false, label, children }: RingPopoverProps): React.JSX.Element {
  const doc = anchor.ownerDocument;
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const element = panel.current;
    const win = doc.defaultView;
    if (!element || !win) return undefined;
    const place = clearOfLine ? placeClear : placeBeside;
    // The tallest it has been: a search that finds little leaves the panel, and the search field, where they are.
    let height = 0;
    const update = (): void => {
      height = clearOfLine ? Math.max(height, element.offsetHeight) : element.offsetHeight;
      setPlace(place(anchor, { width: element.offsetWidth, height }, { width: win.innerWidth, height: win.innerHeight }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    win.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      win.removeEventListener('resize', update);
    };
  }, [anchor, doc, clearOfLine]);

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
      if (anchor.contains(target)) return;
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
