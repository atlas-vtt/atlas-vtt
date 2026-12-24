import { barDimensions } from '../../../styles/designTokens';

/**
 * Diameter of a +/- button under a finger, in UI units: a selected token's UI never has fewer
 * than 2.25 screen pixels to the unit, so the button is 45 px across at least, where a mouse's
 * (a bar's height) is 22.
 */
export const FINGER_STEPPER_SIZE = 20;

/**
 * The panel under a token that is hovered or selected: its name, then a row per bar, whose numbers are in it. In UI units.
 * The selected token's has a - and a + at the ends of each row.
 * With a name and two bars it is as tall as the two wheels of a side (`wheelGeometry`), which share its edges.
 */
export const PANEL = {
  /** The least from the token's edge to the panel. */
  clearance: 6.5,
  paddingTop: 3,
  paddingBottom: 3,
  /** Beside the bars where no buttons stand, and beside the buttons. */
  sidePadding: 3,
  buttonPadding: 3,
  barWidth: 56,
  /** Between a bar and the button at its end. */
  buttonGap: 2,
  nameRow: 8,
  nameGap: 1.6,
  /** A bar's height, and a finger's, whose row is taller still for the buttons. */
  row: 10,
  largeBar: 14,
  rowGap: 2,
  /** `$surface-radius`, the corner of every Atlas surface, at the panel's size on screen. */
  corner: 6.9,
} as const;

/** Height of one bar's row: a finger's buttons are taller than a bar. */
export const panelRowHeight = (finger: boolean): number => (finger ? FINGER_STEPPER_SIZE : PANEL.row);
/** Width of a - or +. */
export const panelButtonSize = (finger: boolean): number => (finger ? FINGER_STEPPER_SIZE : barDimensions.token.height);
/** Half the panel's width, `buttons` of the way (0 to 1) from none to having its buttons. */
export function panelHalfWidth(finger: boolean, buttons: number): number {
  const withButtons = PANEL.buttonGap + panelButtonSize(finger) + PANEL.buttonPadding;
  return PANEL.barWidth / 2 + PANEL.sidePadding + (withButtons - PANEL.sidePadding) * buttons;
}
/** The room for a name on the panel, nearly all of its width: `buttons` of the way from none to having its buttons. */
export const panelNameWidth = (buttons: number): number => 2 * panelHalfWidth(false, buttons) - 2 * PANEL.corner;

/** A name on the panel, 12 pixels on screen: in UI units per pixel of its style. */
export const PANEL_NAME_SCALE = 0.222;
/** And as much larger on a finger's panel; a number in the wheels beside it is as much larger than on a mouse's. */
export const LARGE_NAME = 1.17;
export const LARGE_WHEEL_NUMBER = 1.1;
