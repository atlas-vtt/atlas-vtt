// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Container } from 'pixi.js';
import { ResourceBarView } from '../../../src/app/pixi/token-renderer/resources/ResourceBarView';
import { GAUGE_LOOK } from '../../../src/app/pixi/token-renderer/resources/gaugeLook';
import { RESTING_BAR_HEIGHT } from '../../../src/app/pixi/token-renderer/hud/hudLayout';
import { PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { STRESS } from '../../mocks/resourceFixtures';

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
afterEach(() => { restoreGraphics(); });

/** A bar of six points: its rim, and the lines between its points. */
function parts(panel: number): { rim: Container; lines: Container } {
  const bar = new ResourceBarView(null);
  bar.update({ definition: STRESS, value: { current: 4, max: 6 }, slot: 0 }, false);
  bar.place(0, panel, 57, 0);
  const [rim, , , lines] = bar.view.children as Container[];
  return { rim: rim!, lines: lines! };
}

describe('a bar at rest and on a panel', () => {
  it.each([['at rest', 0, RESTING_BAR_HEIGHT], ['on its way', 0.5, (RESTING_BAR_HEIGHT + PANEL.row) / 2], ['on the panel', 1, PANEL.row]])('has its rim, and lines as high as the groove inside it, %s', (_, panel, height) => {
    const { rim, lines } = parts(panel);
    expect(rim.alpha).toBe(1);
    expect(rim.getLocalBounds().height).toBeGreaterThanOrEqual(height);
    expect(lines.getLocalBounds().height).toBeCloseTo(height - 2 * GAUGE_LOOK.rim);
  });
});
