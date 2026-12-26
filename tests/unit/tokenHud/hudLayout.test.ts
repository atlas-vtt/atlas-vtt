import { describe, expect, it } from 'vitest';
import { hudLayout, RESTING_BAR_HEIGHT, type HudInput } from '../../../src/app/pixi/token-renderer/hud/hudLayout';
import { FINGER_STEPPER_SIZE, PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import { NAMEPLATE_COVER, NAMEPLATE_HEIGHT } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { barDimensions } from '../../../src/app/styles/designTokens';

const { height: BAR, gap: GAP } = barDimensions.token;
const at = (more: Partial<HudInput> = {}): HudInput => ({ bars: 2, name: 0, nameHalf: 0, restingName: true, panel: 0, buttons: 0, scale: 1, restingScale: 1, finger: false, ...more });

describe('the parts below a token', () => {
  it('hang from its edge at rest, bar under bar, below the nameplate where there is one', () => {
    const bare = hudLayout(at());
    expect(bare.barTops).toEqual([2, 2 + BAR + GAP]);
    expect(bare.bottom).toBe(2 + 2 * BAR + GAP);
    const named = hudLayout(at({ name: 1 }));
    expect(named.nameY).toBeLessThan(named.barTops[0]!);
    expect(named.barTops[0]).toBeGreaterThan(bare.barTops[0]!);
  });

  it('make room for a name that is written larger to be read from far, and none for one that does not show', () => {
    const named = hudLayout(at({ name: 1 }));
    const larger = hudLayout(at({ name: 2 }));
    expect(larger.barTops[0]! - named.barTops[0]!).toBeCloseTo(NAMEPLATE_HEIGHT);
    expect(hudLayout(at({ name: 1, restingName: false })).barTops).toEqual(hudLayout(at()).barTops);
  });

  /** The upper edge of the first bar as it is seen, and the name's middle and foot, on the map: a resting bar is slimmer than its place. */
  const onMap = (more: Partial<HudInput>): number[] => {
    const input = at(more);
    const { nameY, barTops } = hudLayout(input);
    const plate = (NAMEPLATE_HEIGHT * input.name * input.restingScale) / input.scale;
    return [(barTops[0]! + ((BAR - RESTING_BAR_HEIGHT) / 2) * (1 - input.panel)) * input.scale, nameY * input.scale, (nameY + plate / 2) * input.scale];
  };

  it.each([['a name', { name: 1 }], ['a name written larger from afar', { name: 1.8 }], ['no name', {}], ['one bar', { name: 1, bars: 1 }]])('stay where they are as the panel opens under them, with %s', (_, token) => {
    const rest = onMap(token);
    for (let i = 1; i <= 10; i++) {
      // The UI grows from its size at rest to the panel's as it opens
      onMap({ ...token, panel: i / 10, buttons: i / 10, scale: 1 + (1.25 * i) / 10 }).forEach((place, part) => expect(place).toBeCloseTo(rest[part]!));
    }
  });

  it('have the panel around both, the name over the bars', () => {
    const { panel, nameY, barTops, bottom } = hudLayout(at({ name: 1, panel: 1, buttons: 1, scale: 2.25 }));
    expect(panel!.y).toBeLessThan(nameY - NAMEPLATE_HEIGHT / 2 / 2.25);
    expect(barTops[0]).toBeGreaterThan(nameY + NAMEPLATE_HEIGHT / 2 / 2.25);
    expect(barTops[1]! + PANEL.row).toBeLessThan(panel!.y + panel!.height);
    expect(bottom).toBe(panel!.y + panel!.height);
    // The panel is centred under the token
    expect(panel!.x).toBe(-panel!.width / 2);
  });

  it('have a panel as wide as its bars and buttons need, or a long name', () => {
    const wide = (nameHalf: number, name = 1): number => hudLayout(at({ name, nameHalf, panel: 1 })).panel!.width;
    expect(wide(20)).toBe(wide(0));
    expect(wide(60)).toBeGreaterThan(120);
    expect(wide(70) - wide(60)).toBeCloseTo(20);
  });

  it.each([[1, 2.25], [2.4, 1], [0.5, 4.5], [5, 1]])('have a field for the name with the same room on every side, its corners about the panel\'s own middles, at %s times', (zoom, scale) => {
    for (const nameHalf of [9, 80]) {
      const { panel, field, barTops, nameY } = hudLayout(at({ name: Math.max(1, 0.9 / zoom), nameHalf, panel: 1, buttons: 1, scale }));
      const above = field!.y - panel!.y;
      expect(above).toBeGreaterThan(1);
      expect(field!.x - panel!.x).toBeCloseTo(above);
      expect(panel!.width - field!.width).toBeCloseTo(2 * above);
      expect(barTops[0]! - (field!.y + field!.height)).toBeCloseTo(above);
      expect(field!.y + field!.height / 2).toBeCloseTo(nameY);
      // Both of a side's corners fit, the upper one concentric wherever the row is tall enough for it
      expect(field!.corner + field!.footCorner).toBeLessThanOrEqual(field!.height + 1e-9);
      if (field!.height > PANEL.corner) expect(field!.corner).toBeCloseTo(PANEL.corner - above);
      expect(field!.width).toBeGreaterThanOrEqual(2 * nameHalf - 1e-9);
    }
  });

  it('come to one place on the open panel whether or not the name shows at rest', () => {
    const open = { name: 1, panel: 1, buttons: 1, scale: 2.25 };
    expect(hudLayout(at({ ...open, restingName: false }))).toEqual(hudLayout(at(open)));
  });

  it('are on their way in between, without a jump: a lower bar only goes down for the larger one over it', () => {
    const tops = Array.from({ length: 21 }, (_, i) => hudLayout(at({ name: 1, panel: i / 20, buttons: i / 20, scale: 1 + (1.25 * i) / 20 })).barTops[1]! * (1 + (1.25 * i) / 20));
    const steps = tops.slice(1).map((top, i) => top - tops[i]!);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(2);
  });

  it('give each row a finger\'s height under a finger, without the rows meeting', () => {
    const { barTops, panel } = hudLayout(at({ panel: 1, buttons: 1, finger: true }));
    expect(barTops[1]! - barTops[0]!).toBeGreaterThanOrEqual(FINGER_STEPPER_SIZE);
    expect(panel!.height).toBeGreaterThan(hudLayout(at({ panel: 1, buttons: 1 })).panel!.height);
  });

  it('have no panel without a bar, and cover no more of the token however large the name grows', () => {
    const large = hudLayout(at({ bars: 0, name: 1, panel: 1, scale: 4 }));
    expect(large.panel).toBeNull();
    const covered = (scale: number): number => NAMEPLATE_HEIGHT - hudLayout(at({ bars: 0, name: 1, scale })).bottom * scale;
    expect(covered(1)).toBeCloseTo(NAMEPLATE_COVER);
    expect(covered(4)).toBeCloseTo(NAMEPLATE_COVER);
  });
});
