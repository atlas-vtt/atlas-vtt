import { PLACE_CLASS } from '../online/gm/dock/dockDom';

/** Online play's button while its menu or panel hangs open above it (`DockButton`). */
const OPEN_DOCK = '.atlas-online-dock__button[aria-expanded="true"]';

/**
 * What the view's own controls take at its bottom left, put on the overlay host: `--atlas-overlay-corner-room`, the
 * height from the view's bottom edge to the top of online play's button (`0px` without one), and
 * `data-atlas-corner-busy` while that button's menu is open. Measured from the laid-out view, so the room follows the
 * styles and the toolbar editor hiding the button; the host lies outside the view, so no style rule can see it.
 */
function readCorner(viewRoot: HTMLElement, el: HTMLElement): void {
  const place = viewRoot.querySelector(`.${PLACE_CLASS}`);
  const box = place && place.getClientRects().length > 0 ? place.getBoundingClientRect() : null;
  const room = box ? Math.max(0, viewRoot.getBoundingClientRect().bottom - box.top) : 0;
  el.style.setProperty('--atlas-overlay-corner-room', `${room}px`);
  el.toggleAttribute('data-atlas-corner-busy', viewRoot.querySelector(OPEN_DOCK) !== null);
}

/** Keeps the host's corner room and busy mark in step with the view until the returned function runs. */
export function followCorner(viewRoot: HTMLElement, el: HTMLElement): () => void {
  // Obsidian's typings give the window the plain Window type, which omits the constructors.
  const win = viewRoot.win as Window & { MutationObserver?: typeof MutationObserver; ResizeObserver?: typeof ResizeObserver };
  // The map's interface changes many times a second: one read, which lays the view out, per frame at most.
  let frame: number | null = null;
  const update = (): void => {
    if (frame !== null) return;
    frame = win.requestAnimationFrame(() => {
      frame = null;
      readCorner(viewRoot, el);
    });
  };
  readCorner(viewRoot, el);
  const mutations = win.MutationObserver ? new win.MutationObserver(update) : null;
  mutations?.observe(viewRoot, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded', 'hidden'] });
  const sizes = win.ResizeObserver ? new win.ResizeObserver(update) : null;
  sizes?.observe(viewRoot);
  return () => {
    mutations?.disconnect();
    sizes?.disconnect();
    if (frame !== null) win.cancelAnimationFrame(frame);
  };
}
