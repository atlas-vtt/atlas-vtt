import { followPointer, swallowNextClick } from './pointerFollow';
import { moveRect, resizeRect, type Frame, type Rect, type ResizeEdge } from './panelGeometry';
import { resizeShaped, type PanelShape } from './panelShape';
import { PAGES_SHOWN } from './flight/flightPlaces';
import { SCROLL_AREA } from '../ui/kit/scrollArea';

/**
 * What a press on a drag handle leaves to the element pressed: it is the page's control, not the handle. A list that
 * scrolls is one too, its scrollbar drawn over it (`SCROLL_AREA`).
 */
const INTERACTIVE = `button, a, input, select, textarea, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="tab"], [data-atlas-no-drag], .${SCROLL_AREA}`;

/** How far a press travels before it moves the panel, so a click on the handle stays a click. */
const MOVE_THRESHOLD = 3;

/** The page's drag handle a press or double-click on `target` is on; null where it is on none, or on a control in one. */
export function dragHandleAt(target: EventTarget | null, host: HTMLElement): Element | null {
  // The host's own window's `Element`: a popout's elements are none of the main window's.
  const own = host.ownerDocument.defaultView?.Element;
  const element = own && target instanceof own ? target : null;
  if (!element || !host.contains(element)) return null;
  const handle = element.closest('[data-atlas-panel-drag]');
  if (!handle || !host.contains(handle)) return null;
  const control = element.closest(INTERACTIVE);
  return control && host.contains(control) ? null : handle;
}

/** Where a move or resize reports its final box once the pointer is let go. */
export type RectCommit = (rect: Rect) => void;

/** Coalesces DOM writes for a pointer drag to at most one per animation frame of `win`. */
function framePaint(win: Window | null, paint: () => void): { schedule: () => void; cancel: () => void } {
  let frame = 0;
  return {
    schedule: (): void => {
      if (frame) return;
      if (!win?.requestAnimationFrame) {
        paint();
        return;
      }
      frame = win.requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    },
    cancel: (): void => {
      if (!frame) return;
      win?.cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/**
 * `distance` in CSS pixels, from `screen` (a CSS pixel's place on the screen) on, made to end on a device pixel of `win`.
 * The compositor draws the pages' canvases and the rest of the panel each on whole device pixels, rounding a place that
 * falls inside one its own way: a panel moved to such a place has its pages a fraction of a pixel off its bars, a
 * fraction that changes from frame to frame as it moves on.
 */
function toDevicePixel(screen: number, distance: number, win: Window | null): number {
  const ratio = win?.devicePixelRatio || 1;
  return Math.round((screen + distance) * ratio) / ratio - screen;
}

/** How long a released resize keeps the pages' scaled picture for a page that never lays them out anew. */
const LAYOUT_WAIT_MS = 1000;

/** The pages a released resize still holds scaled, by the host they are in, and what lets them go. */
const held = new WeakMap<HTMLElement, () => void>();

/**
 * A shaped panel's host takes its new box as a resize ends, but its page lays its pages out at that box only once it
 * renders again, frames later: until then `pages`, still at their old size wherever the new box lays them, keep the
 * picture the drag showed at `shown`, and it goes in the frame they are laid out at their new size.
 */
function holdPages(host: HTMLElement, pages: HTMLElement, shown: DOMRect): void {
  const win = host.ownerDocument.defaultView;
  const now = pages.getBoundingClientRect();
  if (!win || now.width <= 0 || now.height <= 0) return;
  const size = (): string => `${pages.style.width} ${pages.style.height}`;
  const was = size();
  Object.assign(pages.style, { transformOrigin: '0 0', translate: `${shown.left - now.left}px ${shown.top - now.top}px`, scale: `${shown.width / now.width} ${shown.height / now.height}` });
  const release = (): void => {
    watch.disconnect();
    win.clearTimeout(late);
    for (const property of ['transform-origin', 'translate', 'scale']) pages.style.removeProperty(property);
    held.delete(host);
  };
  // Called after the page's render has changed the DOM and before the frame is drawn.
  const watch = new win.MutationObserver(() => {
    if (!pages.isConnected || size() !== was) release();
  });
  watch.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  const late = win.setTimeout(release, LAYOUT_WAIT_MS);
  held.set(host, release);
}

/** Moves a floating panel with the pointer that pressed its handle, from the box `start`, inside `frame`. */
export function followMove(panel: HTMLElement, down: PointerEvent, start: Rect, frame: Frame, commit: RectCommit): void {
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  let moving = false;
  let last = start;
  const blockSelection = (event: Event): void => { event.preventDefault(); };
  // Move on the compositor (`translate` is independent of framer-motion's `transform`) and commit the box on release.
  const paint = framePaint(win, () => {
    panel.style.translate = `${last.x - start.x}px ${last.y - start.y}px`;
  });
  // Where the panel stands on the screen as it starts to move, read once.
  let origin = { left: 0, top: 0 };
  const moved = (dx: number, dy: number): Rect => {
    const box = moveRect(start, dx, dy, frame);
    return { ...box, x: start.x + toDevicePixel(origin.left, box.x - start.x, win), y: start.y + toDevicePixel(origin.top, box.y - start.y, win) };
  };
  const follow = followPointer(panel, down, {
    move: (event) => {
      const dx = event.clientX - down.clientX;
      const dy = event.clientY - down.clientY;
      if (!moving) {
        if (Math.hypot(dx, dy) < MOVE_THRESHOLD) return;
        moving = true;
        origin = panel.getBoundingClientRect();
        panel.classList.add('is-moving');
        doc.addEventListener('selectstart', blockSelection);
        follow.capture();
        // A press on the handle's text began a selection, which the move must not extend.
        doc.getSelection()?.removeAllRanges();
      }
      last = moved(dx, dy);
      paint.schedule();
    },
    end: (_event, lost) => {
      if (!moving) return;
      paint.cancel();
      doc.removeEventListener('selectstart', blockSelection);
      panel.classList.remove('is-moving');
      panel.style.removeProperty('translate');
      if (panel.dataset.mode === 'floating') {
        panel.style.left = `${last.x}px`;
        panel.style.top = `${last.y}px`;
      }
      if (!lost && win) swallowNextClick(win);
      commit(last);
    },
  });
}

/** Resizes a floating panel by the edges `edge` names, with the pointer that pressed them, keeping its `shape` where it has one. */
export function followResize(panel: HTMLElement, handle: HTMLElement, down: PointerEvent, edge: ResizeEdge, start: Rect, frame: Frame, shape: PanelShape | null, commit: RectCommit): void {
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  const host = panel.querySelector<HTMLElement>(':scope > .asi-panel__host');
  let resizing = false;
  let last = start;
  let origin = { left: 0, top: 0 };
  const blockSelection = (event: Event): void => { event.preventDefault(); };
  // Resize the frame once per animation frame while holding the host box steady so the page inside refits once on release.
  const paint = framePaint(win, () => {
    const dx = last.x - start.x;
    const dy = last.y - start.y;
    if (dx !== 0 || dy !== 0) panel.style.translate = `${dx}px ${dy}px`;
    else panel.style.removeProperty('translate');
    panel.style.width = `${last.width}px`;
    panel.style.height = `${last.height}px`;
    // A shaped panel is its page: the held page is scaled to the box, which has its shape, until it refits on release.
    if (shape) host?.style.setProperty('scale', `${last.width / start.width} ${last.height / start.height}`);
  });
  const follow = followPointer(handle, down, {
    move: (event) => {
      if (!resizing) {
        resizing = true;
        // Release any previous held scaling before measuring so layout is read once, not read-write-read.
        if (host) held.get(host)?.();
        origin = panel.getBoundingClientRect();
        const hostWidth = host?.offsetWidth ?? 0;
        const hostHeight = host?.offsetHeight ?? 0;
        if (host && hostWidth > 0 && hostHeight > 0) {
          host.style.width = `${hostWidth}px`;
          host.style.height = `${hostHeight}px`;
        }
        panel.dataset.resizing = edge;
        doc.addEventListener('selectstart', blockSelection);
      }
      const [dx, dy] = [event.clientX - down.clientX, event.clientY - down.clientY];
      const box = shape ? resizeShaped(start, edge, dx, dy, frame, shape) : resizeRect(start, edge, dx, dy, frame);
      // An edge that stays where it is stays put; one that moves comes to a device pixel.
      last = { ...box, x: box.x === start.x ? box.x : start.x + toDevicePixel(origin.left, box.x - start.x, win), y: box.y === start.y ? box.y : start.y + toDevicePixel(origin.top, box.y - start.y, win) };
      paint.schedule();
    },
    end: () => {
      paint.cancel();
      if (resizing) {
        // Read while the host is still held as the drag drew it.
        const pages = shape ? host?.querySelector<HTMLElement>(PAGES_SHOWN) : null;
        const shown = pages?.getBoundingClientRect();
        doc.removeEventListener('selectstart', blockSelection);
        delete panel.dataset.resizing;
        host?.style.removeProperty('width');
        host?.style.removeProperty('height');
        host?.style.removeProperty('scale');
        panel.style.removeProperty('translate');
        if (panel.dataset.mode === 'floating') {
          panel.style.left = `${last.x}px`;
          panel.style.top = `${last.y}px`;
          panel.style.width = `${last.width}px`;
          panel.style.height = `${last.height}px`;
        }
        if (host && pages && shown) holdPages(host, pages, shown);
      }
      commit(last);
    },
  });
  follow.capture();
}
