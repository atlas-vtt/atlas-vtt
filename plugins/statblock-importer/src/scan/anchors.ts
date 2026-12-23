import type { LayerLine } from './scanTypes';

/**
 * Even a poor text layer reads "AC 15" and "HP 81" often enough: every statblock has both lines at
 * its top, so each marks a point inside a statblock's printed box.
 */

/** A point inside a statblock's box, in pixels of a page raster. */
export interface Anchor {
  readonly x: number;
  readonly y: number;
}

/** An armour class or hit point line; the space before its number may be lost. */
const ANCHOR = /^\W{0,3}(A\s?C|H\s?P)\s*\d/;
/** The heading of the ability table, which a page of statblocks has even where no anchor was read. */
const TABLE_HEADING = /MOD\s+SAVE/;

/** Whether a page may hold a statblock at all; the others are never rendered. */
export function mayHoldStatblocks(lines: readonly LayerLine[]): boolean {
  return lines.some((line) => ANCHOR.test(line.text) || TABLE_HEADING.test(line.text));
}

/** The left end of every armour class and hit point line, in a raster of `scale` pixels per page unit. */
export function anchorsOf(lines: readonly LayerLine[], scale: number): Anchor[] {
  return lines.filter((line) => ANCHOR.test(line.text)).map((line) => ({ x: line.x0 * scale, y: (line.y0 + line.y1) / 2 * scale }));
}
