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
} as const;

/** `#rrggbb` as the number PIXI takes. */
export function colorNumber(color: string): number {
  return Number.parseInt(color.slice(1), 16);
}

/** How far the fill of a gauge that defeated its token steps back into the groove. */
const DEFEATED = 0.55;

const WHITE = 0xffffff;
/**
 * How far from white a fill is at least on a light theme, to stand out of a pale groove: a deep one so far
 * that it carries white numbers, a `bright` one (yellow, amber, lime), which that would turn to mud, less.
 */
const DEPTH = { bright: 2.45, deep: 3 } as const;
const BRIGHT = 2.2;
/** Between the two depths. */
const CARRIES_WHITE = 2.8;
const deepened = new Map<number, number>();

/**
 * `color` as a light theme's gauges show it. The colours are chosen to glow on a dark track; on a pale one
 * they glare. Each is dimmed until it is deep enough (`DEPTH`), its weaker channels more than its strongest: yellow
 * turns to gold and green to a fuller green, and neither to mud as with black mixed in.
 */
export function gaugeTone(color: number): number {
  if (isDarkTheme()) return color;
  let tone = deepened.get(color);
  if (tone === undefined) {
    tone = color;
    const depth = contrastRatio(color, WHITE) < BRIGHT ? DEPTH.bright : DEPTH.deep;
    for (let step = 1; contrastRatio(tone, WHITE) < depth; step++) {
      const dimmed = (shift: number): number => Math.round(255 * (((color >> shift) & 0xff) / 255) ** (1 + 0.05 * step) * (1 - 0.012 * step)) << shift;
      tone = dimmed(16) | dimmed(8) | dimmed(0);
    }
    deepened.set(color, tone);
  }
  return tone;
}

/** Whether numbers on a light theme's fill in `tone` are white; on a bright one they stay in the theme's ink. */
export const carriesWhite = (tone: number): boolean => contrastRatio(tone, WHITE) >= CARRIES_WHITE;

/** What a gauge is filled with: the resource's colour, its warnings, and a dimmed one once it has defeated its token. */
export function gaugeColor(definition: ResourceDefinition, value: ResourceValue): number {
  const color = gaugeTone(colorNumber(resourceColor(definition, value)));
  return definition.defeatedWhenSpent && isSpent(definition, value) ? mixColor(color, canvasGrooveColor(), DEFEATED) : color;
}

/** Below this contrast a fill's end is told from the groove by a mark, not by its colour alone; less will do on a light theme, whose fills are deepened (`gaugeTone`). */
const TOLD_APART = { dark: 2.2, light: 1.5 } as const;
const toldApart = (color: number): boolean => contrastRatio(color, canvasGrooveColor()) >= TOLD_APART[isDarkTheme() ? 'dark' : 'light'];

/** The colour of the mark at the end of a fill in `color`, or null where the fill stands out by itself. */
export function gaugeEndMark(color: number): number | null {
  if (toldApart(color)) return null;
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
  return toldApart(color) ? color : mixColor(color, 0x000000, 0.3);
}
