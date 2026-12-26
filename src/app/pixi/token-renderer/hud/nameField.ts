import type { Graphics } from 'pixi.js';
import { canvasBadgeColors } from '../../utils/canvasBadgeColors';
import { uiCorner } from '../../utils/squareCorners';
import type { PartBox } from '../../utils/uiParts';

/** Where a token's name is written on its panel: as far from the panel's edge on every side as from the first bar, its corners about the same middles as the panel's. In UI units. */
export interface NameField extends PartBox {
  readonly corner: number;
  /** The lower corners', which are tighter where the row is too low for two round ones above each other. */
  readonly footCorner: number;
}

/** The field's quiet well, a share of the ink, and the line round it while the name is written, in UI units. */
const WELL = 0.09;
const LINE = 0.6;

/** Draws `field` as it lights up under the pointer, and, with a `line` in that colour, as it is written in: one shape for both. */
export function drawNameField(g: Graphics, { x, y, width, height, corner, footCorner }: NameField, line: number | null = null): void {
  const [top, foot] = [uiCorner(corner), uiCorner(footCorner)];
  g.clear().roundShape([
    { x, y, radius: top }, { x: x + width, y, radius: top },
    { x: x + width, y: y + height, radius: foot }, { x, y: y + height, radius: foot },
  ], 0).fill({ color: canvasBadgeColors().stroke, alpha: WELL });
  // Within its edge: it takes no more room than under the pointer
  if (line !== null) g.stroke({ width: LINE, color: line, alignment: 1 });
}
