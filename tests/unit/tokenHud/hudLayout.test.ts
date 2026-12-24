import { describe, expect, it } from 'vitest';
import { aboveHeight, hudLayout, type HudInput } from '../../../src/app/pixi/token-renderer/hud/hudLayout';
import { FINGER_STEPPER_SIZE, PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import { NAMEPLATE_COVER, NAMEPLATE_HEIGHT } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { barDimensions } from '../../../src/app/styles/designTokens';

const { height: BAR, gap: GAP } = barDimensions.token;
const at = (more: Partial<HudInput> = {}): HudInput => ({ bars: 2, named: false, restingName: more.named ? 1 : 0, panel: 0, buttons: 0, scale: 1, restingScale: 1, finger: false, clearance: PANEL.clearance, above: null, tuck: 0, ...more });

describe('the parts below a token', () => {
  it('hang from its edge at rest, bar under bar, below the nameplate where there is one', () => {
    const bare = hudLayout(at());
    expect(bare.barTops).toEqual([2, 2 + BAR + GAP]);
    expect(bare.bottom).toBe(2 + 2 * BAR + GAP);
    const named = hudLayout(at({ named: true }));
    expect(named.nameY).toBeLessThan(named.barTops[0]!);
    expect(named.barTops[0]).toBeGreaterThan(bare.barTops[0]!);
  });

  it('make room for a name that is written larger to be read from far, and none for one that does not show', () => {
    const named = hudLayout(at({ named: true }));
    const larger = hudLayout(at({ named: true, restingName: 2 }));
    expect(larger.barTops[0]! - named.barTops[0]!).toBeCloseTo(NAMEPLATE_HEIGHT);
    expect(hudLayout(at({ named: true, restingName: 0 })).barTops).toEqual(hudLayout(at()).barTops);
  });

  it('leave the token\'s art free and stand on the panel, name over bars, once it is open', () => {
    const { panel, nameY, barTops, bottom } = hudLayout(at({ named: true, panel: 1, buttons: 1 }));
    expect(panel!.y).toBe(PANEL.clearance);
    expect(nameY - PANEL.nameRow / 2).toBeGreaterThan(panel!.y);
    expect(barTops[0]).toBeGreaterThan(nameY + PANEL.nameRow / 2);
    expect(barTops[1]! + PANEL.row).toBeLessThan(panel!.y + panel!.height);
    expect(bottom).toBe(panel!.y + panel!.height);
    // The panel is centred under the token
    expect(panel!.x).toBe(-panel!.width / 2);
  });

  it('stand as far off as the selection\'s ring needs, bars and all', () => {
    const usual = hudLayout(at({ panel: 1, buttons: 1 }));
    const further = hudLayout(at({ panel: 1, buttons: 1, clearance: PANEL.clearance + 4 }));
    expect(further.panel!.y - usual.panel!.y).toBeCloseTo(4);
    expect(further.barTops[1]! - usual.barTops[1]!).toBeCloseTo(4);
    expect(further.panel!.height).toBeCloseTo(usual.panel!.height);
  });

  it('are on their way in between, without a jump', () => {
    const tops = Array.from({ length: 21 }, (_, i) => hudLayout(at({ named: true, panel: i / 20, buttons: i / 20 })).barTops[1]!);
    const steps = tops.slice(1).map((top, i) => top - tops[i]!);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.2);
  });

  it('give each row a finger\'s height under a finger, without the rows meeting', () => {
    const { barTops, panel } = hudLayout(at({ panel: 1, buttons: 1, finger: true }));
    expect(barTops[1]! - barTops[0]!).toBeGreaterThanOrEqual(FINGER_STEPPER_SIZE);
    expect(panel!.height).toBeGreaterThan(hudLayout(at({ panel: 1, buttons: 1 })).panel!.height);
  });

  it('lie on the token\'s own lower edge while another stands right below', () => {
    const { barTops, bottom } = hudLayout(at({ tuck: 1 }));
    expect(barTops[0]).toBeLessThan(0);
    expect(bottom).toBeLessThanOrEqual(1);
    // An open panel does not care who stands below
    expect(hudLayout(at({ tuck: 1, panel: 1, buttons: 1 }))).toEqual(hudLayout(at({ panel: 1, buttons: 1 })));
  });

  it('stand over the head instead where that is free, name over bars, the art and the ring left clear', () => {
    const foot = -70;
    const { nameY, barTops, bottom } = hudLayout(at({ named: true, above: foot }));
    const seen = barTops.map((top) => ({ top: top + (BAR - 6.5) / 2, bottom: top + (BAR + 6.5) / 2 }));
    expect(seen[1]!.bottom).toBeCloseTo(foot);
    expect(seen[1]!.top - seen[0]!.bottom).toBeCloseTo(1.5);
    expect(seen[0]!.top - (nameY + NAMEPLATE_HEIGHT / 2)).toBeCloseTo(3);
    expect(nameY - NAMEPLATE_HEIGHT / 2).toBeCloseTo(foot - aboveHeight(2, 1));
    // Nothing of them hangs below the token
    expect(bottom).toBe(0);
    // They stay there until they went out, however far the panel is
    expect(hudLayout(at({ named: true, above: foot, panel: 0.4 })).barTops).toEqual(barTops);
  });

  it('have no panel without a bar, and cover no more of the token however large the name grows', () => {
    const large = hudLayout(at({ bars: 0, named: true, panel: 1, scale: 4 }));
    expect(large.panel).toBeNull();
    const covered = (scale: number): number => (16 - hudLayout(at({ bars: 0, named: true, scale })).bottom) * scale;
    expect(covered(1)).toBeCloseTo(NAMEPLATE_COVER);
    expect(covered(4)).toBeCloseTo(NAMEPLATE_COVER);
  });
});
