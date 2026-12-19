import type { Room } from './leafDepth';
import type { Box } from './leafPlan';

/**
 * The room a leaf turning in `host` has around `pages` (its pages' box in the layer): up to the edges of the Atlas view
 * the panels stand in, which nothing inside can draw past (Obsidian's tab bar above it, the window's edge below). Every
 * clip between the leaf and the view is lifted while it turns (`_page-turn.scss`). Reads the layout once.
 */
export function leafRoom(host: HTMLElement, pages: Box): Room {
  const at = host.getBoundingClientRect();
  const view = host.closest('.asi-panels')?.getBoundingClientRect() ?? viewportOf(host);
  const left = at.left + pages.left;
  const top = at.top + pages.top;
  return { above: top - view.top, below: view.bottom - (top + pages.height), left: left - view.left, right: view.right - (left + pages.width) };
}

function viewportOf(host: HTMLElement): { top: number; bottom: number; left: number; right: number } {
  const root = host.ownerDocument.documentElement;
  return { top: 0, left: 0, bottom: root.clientHeight, right: root.clientWidth };
}
