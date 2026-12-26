import { barDimensions } from '../../../styles/designTokens';

/**
 * Diameter of a +/- button under a finger, in UI units: a selected token's UI never has fewer
 * than 2.25 screen pixels to the unit, so the button is 45 px across at least, where a mouse's
 * (a bar's height) is 22.
 */
export const FINGER_STEPPER_SIZE = 20;

/**
 * The panel of a token that is hovered or selected: its name, then a row per bar, whose numbers are in it. In UI units.
 * The selected token's has a - and a + at the ends of each row.
 */
export const PANEL = {
  paddingTop: 3,
  /** The least round the field the name is written in. */
  aroundName: 1.2,
  /** And its least corner. */
  leastCorner: 1.2,
  paddingBottom: 3,
  /** Beside the bars where no buttons stand, and beside the buttons. */
  sidePadding: 3,
  buttonPadding: 3,
  barWidth: 56,
  /** Between a bar and the button at its end. */
  buttonGap: 2,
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

/** How much larger than on a mouse's panel a number is written in the wheels beside a finger's. */
export const LARGE_WHEEL_NUMBER = 1.1;
