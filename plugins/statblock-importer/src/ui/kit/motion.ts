/** Web Animations counterparts of the motion tokens in `styles/kit/_tokens.scss`. */

/** `$transition-ease-out` as control points, for Motion's `ease` and `cubicBezier`. */
export const EASE_OUT_CONTROL_POINTS = [0.23, 1, 0.32, 1] as const;

/**
 * Panels and dialogs open by fading in while they rise and grow into place, and
 * close the same way in reverse, a little quicker.
 */
export const PANEL_ENTER_MS = 220;
export const PANEL_EXIT_MS = 180;
