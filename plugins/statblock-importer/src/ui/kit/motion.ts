/** Web Animations counterparts of the motion tokens in `styles/kit/_tokens.scss`, matching Atlas's `src/app/utils/motion.ts`. */

/** `$transition-ease-out` as control points, for Motion's `ease` and `cubicBezier`. */
export const EASE_OUT_CONTROL_POINTS = [0.23, 1, 0.32, 1] as const;

/** `$transition-ease` as control points, for Motion's `ease`: a change of colour or opacity, gentle at both ends. */
export const EASE_CONTROL_POINTS = [0.4, 0, 0.2, 1] as const;

/** `$transition-ease-out`: entering and leaving elements. */
export const MOTION_EASE_OUT = `cubic-bezier(${EASE_OUT_CONTROL_POINTS.join(', ')})`;

/** `$transition-fast`, `$transition-normal`, `$transition-slow`. */
export const MOTION_FAST_MS = 100;
export const MOTION_NORMAL_MS = 200;
export const MOTION_SLOW_MS = 300;

/**
 * Panels and dialogs open by fading in while they rise and grow into place, and
 * close the same way in reverse, a little quicker and over a shorter distance.
 */
export const PANEL_ENTER_FROM = 'translateY(8px) scale(0.97)';
export const PANEL_EXIT_TO = 'translateY(4px) scale(0.98)';
export const PANEL_ENTER_MS = 220;
export const PANEL_EXIT_MS = 180;
