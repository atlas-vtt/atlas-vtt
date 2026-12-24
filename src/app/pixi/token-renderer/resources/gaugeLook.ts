import { contrastRatio, mixColor } from '../../../styles/designTokens';
import { resourceColor } from '../../../resources/resourceColors';
import type { ResourceDefinition, ResourceValue } from '../../../resources/resourceTypes';
import { isSpent } from '../../../resources/resourceValues';
import { canvasBadgeColors, canvasGrooveColor, isDarkTheme } from '../../utils/canvasBadgeColors';
import { UI_HAIRLINE } from '../../utils/uiParts';

/**
 * The look every resource shares, bar or wheel: a flat fill in the resource's colour lying in a quiet
 * groove, inside a raised rim in the theme's face. In UI units.
 */
export const GAUGE_LOOK = {
  /** From a gauge's outer edge to its groove, hairline included. */
  rim: UI_HAIRLINE + 0.6,
  /** Width of the gap between two points. */
  division: 0.75,
  /** The dot in the middle of an empty point: what is spent is counted as easily as what is left. */
  dot: 0.45,
  dotAlpha: 0.6,
  /** The least width of a point that holds a dot. */
  dotRoom: 3,
} as const;

/** `#rrggbb` as the number PIXI takes. */
export function colorNumber(color: string): number {
  return Number.parseInt(color.slice(1), 16);
}

/** How far the fill of a gauge that defeated its token steps back into the groove. */
const DEFEATED = 0.55;

/** What a gauge is filled with: the resource's colour, its warnings, and a dimmed one once it has defeated its token. */
export function gaugeColor(definition: ResourceDefinition, value: ResourceValue): number {
  const color = colorNumber(resourceColor(definition, value));
  return definition.defeatedWhenSpent && isSpent(definition, value) ? mixColor(color, canvasGrooveColor(), DEFEATED) : color;
}

/** Below this contrast a fill's end is told from the groove by a mark, not by its colour alone. */
const TOLD_APART = 2.2;

/** The colour of the mark at the end of a fill in `color`, or null where the fill stands out by itself. */
export function gaugeEndMark(color: number): number | null {
  if (contrastRatio(color, canvasGrooveColor()) >= TOLD_APART) return null;
  return contrastRatio(color, 0x171717) >= contrastRatio(color, 0xffffff) ? 0x171717 : 0xffffff;
}

/** The colour hit points leave behind as they go: warm whatever the bar's own is, for it is a wound. */
const WOUND = 0xf4545a;

/** What the part just lost of a gauge is seen in, before it closes up. */
export function gaugeLostColor({ defeatedWhenSpent, color }: ResourceDefinition): number {
  return defeatedWhenSpent ? WOUND : colorNumber(color);
}

/** The edge of a point just spent, on a gauge filled in `color`: the theme's ink on a dark one; on a light one, where that is black, the fill's own colour. */
export function gaugeShellInk(color: number): number {
  return isDarkTheme() ? canvasBadgeColors().stroke : color;
}

/** The ring round a value without a gauge, in its colour, kept from the pale of an empty groove on a light theme. */
export function gaugeKeyColor(color: number): number {
  return contrastRatio(color, canvasGrooveColor()) >= TOLD_APART ? color : mixColor(color, 0x000000, 0.3);
}
