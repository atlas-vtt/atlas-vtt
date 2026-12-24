import { UI_HAIRLINE } from '../../utils/uiParts';

/**
 * The look every resource shares, bar or wheel: a raised rim in the theme's face and hairline
 * (`drawRaised`), a dark well inside it, and a flat fill in the resource's colour that lies in the
 * well edge to edge. In UI units.
 */
export const GAUGE_LOOK = {
  /** From the gauge's outer edge to its well, hairline included. */
  rim: UI_HAIRLINE + 0.75,
  /** Width of the line between two points. */
  division: 0.8,
} as const;

/** `#rrggbb` as the number PIXI takes. */
export function colorNumber(color: string): number {
  return Number.parseInt(color.slice(1), 16);
}
