/**
 * Atlas's own motion tokens and window enter/exit rules, cut from Atlas beta 1204472ee (`styles/_tokens.scss`,
 * `src/app/utils/motion.ts`, `src/app/packages/components/primitives/dialogMotion.ts`,
 * `src/app/packages/components/asset-manager/components/windowMotion.ts`, and
 * `src/app/react/components/CommandPalette.tsx`). The importer's motion parity test holds the importer's kit tokens,
 * stylesheet tokens and panel variants beside these values, as `kitLikeAtlas` holds its controls beside `atlasKit.css`.
 */

export const ATLAS_CSS_MOTION = {
  '$transition-fast': '100ms',
  '$transition-normal': '200ms',
  '$transition-slow': '300ms',
  '$transition-press': '160ms',
  '$transition-ease': 'cubic-bezier(0.4, 0, 0.2, 1)',
  '$transition-ease-out': 'cubic-bezier(0.23, 1, 0.32, 1)',
  '$transition-ease-in-out': 'cubic-bezier(0.77, 0, 0.175, 1)',
} as const;

export const ATLAS_JS_MOTION = {
  EASE_OUT_CONTROL_POINTS: [0.23, 1, 0.32, 1],
  EASE_CONTROL_POINTS: [0.4, 0, 0.2, 1],
  MOTION_EASE_OUT: 'cubic-bezier(0.23, 1, 0.32, 1)',
  MOTION_FAST_MS: 100,
  MOTION_NORMAL_MS: 200,
  MOTION_SLOW_MS: 300,
  PANEL_ENTER_FROM: 'translateY(8px) scale(0.97)',
  PANEL_EXIT_TO: 'translateY(4px) scale(0.98)',
  PANEL_ENTER_MS: 220,
  PANEL_EXIT_MS: 180,
} as const;

/** Atlas's Asset Manager window (`AssetManagerWindow.tsx`: `passThroughOnExit(useDialogWindowVariants())`). */
export const ATLAS_ASSET_MANAGER_WINDOW = {
  hidden: { opacity: 0, transform: ATLAS_JS_MOTION.PANEL_ENTER_FROM },
  visible: { opacity: 1, transform: 'translateY(0px) scale(1)', duration: ATLAS_JS_MOTION.PANEL_ENTER_MS / 1000, ease: ATLAS_JS_MOTION.EASE_OUT_CONTROL_POINTS },
  exit: { opacity: 0, transform: ATLAS_JS_MOTION.PANEL_EXIT_TO, pointerEvents: 'none', duration: ATLAS_JS_MOTION.PANEL_EXIT_MS / 1000, ease: ATLAS_JS_MOTION.EASE_OUT_CONTROL_POINTS },
  reducedExit: { opacity: 0, pointerEvents: 'none', duration: ATLAS_JS_MOTION.PANEL_EXIT_MS / 1000, ease: ATLAS_JS_MOTION.EASE_OUT_CONTROL_POINTS },
} as const;
