import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TargetAndTransition } from 'framer-motion';
import { frameVariants } from '../../src/panels/panelMotion';
import * as kitMotion from '../../src/ui/kit/motion';
import { ATLAS_ASSET_MANAGER_WINDOW, ATLAS_CSS_MOTION, ATLAS_JS_MOTION } from '../fixtures/atlasMotion';

const TOKENS_SCSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../styles/kit/_tokens.scss');

/** Reads `$name: value;` declarations from `styles/kit/_tokens.scss`, ignoring trailing comments. */
function scssTokens(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const line of source.split('\n')) {
    const match = /^\s*(\$[\w-]+):\s*([^;]+);/.exec(line);
    if (match?.[1] && match[2]) found[match[1]] = match[2].trim();
  }
  return found;
}

describe('the importer’s motion tokens and panel open/close beside Atlas', () => {
  it('holds the same JS motion tokens as Atlas', () => {
    expect({
      EASE_OUT_CONTROL_POINTS: kitMotion.EASE_OUT_CONTROL_POINTS,
      EASE_CONTROL_POINTS: kitMotion.EASE_CONTROL_POINTS,
      MOTION_EASE_OUT: kitMotion.MOTION_EASE_OUT,
      MOTION_FAST_MS: kitMotion.MOTION_FAST_MS,
      MOTION_NORMAL_MS: kitMotion.MOTION_NORMAL_MS,
      MOTION_SLOW_MS: kitMotion.MOTION_SLOW_MS,
      PANEL_ENTER_FROM: kitMotion.PANEL_ENTER_FROM,
      PANEL_EXIT_TO: kitMotion.PANEL_EXIT_TO,
      PANEL_ENTER_MS: kitMotion.PANEL_ENTER_MS,
      PANEL_EXIT_MS: kitMotion.PANEL_EXIT_MS,
    }).toEqual(ATLAS_JS_MOTION);
  });

  it('holds the same stylesheet transition tokens as Atlas', () => {
    const tokens = scssTokens(readFileSync(TOKENS_SCSS, 'utf8'));
    for (const [name, expected] of Object.entries(ATLAS_CSS_MOTION)) {
      expect(tokens[name], name).toBe(expected);
    }
  });

  it('enters and exits a book panel with the same transform, opacity, duration, easing and pass-through as Atlas’s asset manager window', () => {
    const variants = frameVariants(false, false, false);
    const hidden = variants.hidden as TargetAndTransition;
    const visible = variants.visible as TargetAndTransition;
    const exit = variants.exit as TargetAndTransition;
    expect({ opacity: hidden.opacity, transform: hidden.transform }).toEqual(ATLAS_ASSET_MANAGER_WINDOW.hidden);
    expect({ opacity: visible.opacity, transform: visible.transform, transition: visible.transition }).toEqual({
      opacity: ATLAS_ASSET_MANAGER_WINDOW.visible.opacity,
      transform: ATLAS_ASSET_MANAGER_WINDOW.visible.transform,
      transition: { duration: ATLAS_ASSET_MANAGER_WINDOW.visible.duration, ease: [...ATLAS_ASSET_MANAGER_WINDOW.visible.ease] },
    });
    expect({ opacity: exit.opacity, transform: exit.transform, pointerEvents: exit.pointerEvents, transition: exit.transition }).toEqual({
      opacity: ATLAS_ASSET_MANAGER_WINDOW.exit.opacity,
      transform: ATLAS_ASSET_MANAGER_WINDOW.exit.transform,
      pointerEvents: ATLAS_ASSET_MANAGER_WINDOW.exit.pointerEvents,
      transition: { duration: ATLAS_ASSET_MANAGER_WINDOW.exit.duration, ease: [...ATLAS_ASSET_MANAGER_WINDOW.exit.ease] },
    });
  });

  it('removes movement under reduced motion as Atlas’s fading window variants do', () => {
    const variants = frameVariants(true, false, false);
    const hidden = variants.hidden as TargetAndTransition;
    const visible = variants.visible as TargetAndTransition;
    const exit = variants.exit as TargetAndTransition;
    expect(hidden.transform).toBeUndefined();
    expect(visible.transform).toBeUndefined();
    expect(exit.transform).toBeUndefined();
    expect({ opacity: exit.opacity, pointerEvents: exit.pointerEvents, transition: exit.transition }).toEqual({
      opacity: ATLAS_ASSET_MANAGER_WINDOW.reducedExit.opacity,
      pointerEvents: ATLAS_ASSET_MANAGER_WINDOW.reducedExit.pointerEvents,
      transition: { duration: ATLAS_ASSET_MANAGER_WINDOW.reducedExit.duration, ease: [...ATLAS_ASSET_MANAGER_WINDOW.reducedExit.ease] },
    });
  });
});
