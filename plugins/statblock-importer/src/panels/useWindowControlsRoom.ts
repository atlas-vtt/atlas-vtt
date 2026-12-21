import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/** Obsidian's minimise, maximise and close buttons of a frameless window on Windows and Linux. */
const WINDOW_CONTROLS = '.titlebar-button-container.mod-right';
/** How far the panel's buttons stand left of their corner; the page's bar keeps the same room. */
export const CONTROLS_SHIFT = '--atlas-panel-controls-shift';
/** The room left between the moved buttons and the window's: the top row's own gap. */
const GAP = 8;

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;

/**
 * How far buttons resting at `resting` must move left to stand clear of the window's buttons: 0 where those are not
 * there (macOS, a framed window) or lie elsewhere.
 */
export function windowControlsClearance(resting: Box, controls: Box | undefined): number {
  if (!controls || controls.width === 0 || controls.height === 0) return 0;
  const overlapsY = resting.top < controls.bottom && resting.bottom > controls.top;
  const overlapsX = resting.left < controls.right && resting.right > controls.left;
  return overlapsY && overlapsX ? resting.right - controls.left + GAP : 0;
}

/**
 * Moves a panel's buttons left, clear of a frameless window's own buttons on Windows and Linux. Those lie over the
 * view's top right corner, above every page, and take presses there, so a full panel's stash, full and close buttons
 * beneath them could not be pressed. Measured again whenever `key` (the panel's mode and box) changes, the window or
 * panel resizes, or the returned callback runs (after an entrance motion moved it).
 */
export function useWindowControlsRoom(frame: RefObject<HTMLElement | null>, key: string): () => void {
  const measure = useCallback((): void => {
    const element = frame.current;
    if (!element || element.classList.contains('is-moving') || element.hasAttribute('data-resizing')) return;
    const shift = parseFloat(element.style.getPropertyValue(CONTROLS_SHIFT)) || 0;
    const controls = element.ownerDocument.querySelector(WINDOW_CONTROLS);
    if (!controls) {
      if (shift !== 0) element.style.removeProperty(CONTROLS_SHIFT);
      return;
    }
    const buttons = element.querySelector<HTMLElement>('.asi-panel__buttons');
    if (!buttons) return;
    const box = buttons.getBoundingClientRect();
    // Where the buttons rest unmoved: the shift they stand at now, undone.
    const resting = { left: box.left + shift, right: box.right + shift, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
    const next = windowControlsClearance(resting, controls.getBoundingClientRect());
    if (next !== shift) element.style.setProperty(CONTROLS_SHIFT, `${next}px`);
  }, [frame]);

  useLayoutEffect(() => {
    const element = frame.current;
    const win = element?.ownerDocument.defaultView;
    if (!element || !win) return undefined;
    const observer = 'ResizeObserver' in win ? new win.ResizeObserver(measure) : null;
    observer?.observe(element);
    const controls = element.ownerDocument.querySelector(WINDOW_CONTROLS);
    if (controls) observer?.observe(controls);
    const body = element.ownerDocument.body;
    const bodyWatch = body && 'MutationObserver' in win ? new win.MutationObserver(measure) : null;
    bodyWatch?.observe(body, { attributes: true, attributeFilter: ['class'] });
    win.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      bodyWatch?.disconnect();
      win.removeEventListener('resize', measure);
    };
  }, [frame, measure]);

  // As the panel mounts the observer's first report measures, after the window lays it out; measured now, it would
  // force that layout in the frame its book sets out in.
  const mounted = useRef(false);
  useLayoutEffect(() => {
    const win = frame.current?.ownerDocument.defaultView;
    if (mounted.current || !win || !('ResizeObserver' in win)) measure();
    mounted.current = true;
  }, [frame, key, measure]);

  return measure;
}
