/** Where a page marks a bar of its own, named by the attribute's value (`BarName`), for Zen mode to show alone. */
export const BAR_ATTRIBUTE = 'data-atlas-panel-bar';

/**
 * The bars of a book's panel, each shown and hidden as one: the header, which is the top row with the panel's buttons
 * and the reader's bar under it, and the side panel. Every element marked with a bar's name is that bar.
 */
export type BarName = 'header' | 'side';

/** The attribute that makes an element part of the bar `name`. */
export const barMark = (name: BarName): { readonly [BAR_ATTRIBUTE]: BarName } => ({ [BAR_ATTRIBUTE]: name });

/** How far past the panel's edge a bar lying at that edge is found, so the pointer coming over from the map finds it. */
export const BAR_REACH_PX = 16;

/** How long the pointer rests before only the bar it lies on stays. */
export const REST_MS = 2500;

/** A bar's edge this close to the panel's lies at it. */
const AT_EDGE_PX = 1.5;

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface BarBox extends Box {
  readonly name: string;
}

/** `bar` grown past each edge of `panel` it lies at by `reach`. */
export function reachOf(bar: Box, panel: Box, reach = BAR_REACH_PX): Box {
  return {
    left: bar.left - (Math.abs(bar.left - panel.left) <= AT_EDGE_PX ? reach : 0),
    top: bar.top - (Math.abs(bar.top - panel.top) <= AT_EDGE_PX ? reach : 0),
    right: bar.right + (Math.abs(bar.right - panel.right) <= AT_EDGE_PX ? reach : 0),
    bottom: bar.bottom + (Math.abs(bar.bottom - panel.bottom) <= AT_EDGE_PX ? reach : 0),
  };
}

const holds = (box: Box, x: number, y: number): boolean => x >= box.left && x < box.right && y >= box.top && y < box.bottom;

/**
 * The names of the bars of a panel at `panel` the pointer at (`x`, `y`) is over: over a bar's own box, or, while it
 * moves, over the reach of a bar lying at the panel's edge. Resting, only a bar it lies on counts.
 */
export function barsAt(x: number, y: number, panel: Box, bars: readonly BarBox[], resting: boolean): string[] {
  return [...new Set(bars.filter((bar) => holds(resting ? bar : reachOf(bar, panel), x, y)).map((bar) => bar.name))];
}

/** The bars shown, as the panel marks them: their names in order, once each, space separated; empty for none. */
export const shownMark = (names: Iterable<string>): string => [...new Set(names)].sort().join(' ');
