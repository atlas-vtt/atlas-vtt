import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { wall } from '../../helpers/fallbackPictureScenes';
import { seededRandom } from '../../helpers/randomFog';
import type { WallSegment } from '../../../src/app/types/wallTypes';
import type { EngineLight } from '../../../src/app/pixi/lighting/engine/types';
import type { FlickerSample } from '../../../src/app/pixi/lighting/lightFlicker';
import { computeVisibility } from '../../../src/app/vision/visibility';
import { areaParts } from '../../../src/app/vision/areaReach';
import { Reaches } from '../../../src/app/pixi/token-renderer/look/depth/lampReach';
import { DAYLIGHT, lightOn, type SceneLights, type TokenLight } from '../../../src/app/pixi/token-renderer/look/depth/lamps';
import { LampUniforms } from '../../../src/app/pixi/token-renderer/look/depth/lampUniforms';
import { lightTokens } from '../../../src/app/pixi/token-renderer/look/depth/sceneLights';

const R = 50;

/** The circle of `radius` around (`x`, `y`), cut off at `right` as a wall there cuts a light's reach. */
const circle = (x: number, y: number, radius: number, right = Infinity): { x: number; y: number }[] =>
  Array.from({ length: 96 }, (_, i) => ({ x: Math.min(right, x + radius * Math.cos((i * Math.PI) / 48)), y: y + radius * Math.sin((i * Math.PI) / 48) }));
const box = (left: number, top: number, right: number, bottom: number): { x: number; y: number }[] => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];

function torch(x: number, y: number, changes: Partial<EngineLight> = {}): EngineLight {
  const dim = changes.dim ?? 600;
  return { key: `${x},${y}`, x, y, bright: 300, dim, flame: 10, color: [1, 0.6, 0.2], intensity: 1, animation: 'none', area: circle(x, y, dim), ...changes };
}

const on = (lights: EngineLight[], x = 0, y = 0, scene: Partial<SceneLights> = {}): TokenLight => lightOn({ lights, ambient: 0.05, ...scene }, { x, y }, R);
const shares = (light: TokenLight): number => light.lamps.reduce((sum, { share }) => sum + share, 0);
/** Which way the lamps of `light` stand together, by their shares. */
const side = (light: TokenLight): [number, number] => light.lamps.reduce(([x, y], lamp) => [x + (lamp.x / Math.hypot(lamp.x, lamp.y, 1)) * lamp.share, y + (lamp.y / Math.hypot(lamp.x, lamp.y, 1)) * lamp.share], [0, 0]);

/** The widest change of what the shader is told as the token moves a pixel at a time from `from` to `to` along `y`. */
function widestStep(at: (x: number) => TokenLight, from: number, to: number): number {
  const seen = (light: TokenLight): number[] => {
    const hues = [0, 0, 0];
    for (const { share, colour } of light.lamps) colour.forEach((channel, i) => { hues[i]! += channel * share; });
    return [light.sun, ...hues, ...side(light)];
  };
  let before = seen(at(from));
  let widest = 0;
  for (let x = from + 1; x < to; x++) {
    const now = seen(at(x));
    now.forEach((value, i) => { widest = Math.max(widest, Math.abs(value - before[i]!)); });
    before = now;
  }
  return widest;
}

describe('the light that shapes a token', () => {
  it('is daylight where no light reaches it', () => {
    expect(on([])).toBe(DAYLIGHT);
    expect(on([torch(700, 0)])).toBe(DAYLIGHT);
    expect(on([torch(200, 0, { darkness: true })])).toBe(DAYLIGHT);
  });

  it('comes from where the light stands, in its hue', () => {
    const [lamp, ...others] = on([torch(200, 0)]).lamps;
    expect(others).toEqual([]);
    expect(lamp).toMatchObject({ key: '200,0', x: 4, y: 0 });
    expect(lamp!.colour[0]).toBe(1);
    expect(lamp!.colour[2]).toBeLessThan(lamp!.colour[1]);
  });

  it('tells nothing of a light behind a wall, however near the wall the token stands', () => {
    // The light's area ends at 150; the token's middle is just past it.
    const behind = (x: number): EngineLight => torch(x, 0, { area: circle(x, 0, 600, 150) });
    const walls = [wall('w', { x: 150, y: -700 }, { x: 150, y: 700 })];
    for (const x of [151, 155, 170, 199]) {
      expect(on([behind(0)], x, 0, { walls }), `${x}`).toBe(DAYLIGHT);
      expect(on([behind(60)], x, 0, { walls }), `${x}`).toBe(DAYLIGHT);
    }
    expect(shares(on([behind(0)], 125, 0, { walls }))).toBeGreaterThan(0.8);
  });

  it('leaves a light bit by bit, from the first part of it in the dark to the last', () => {
    // Out of its range, and into the shadow a wall throws.
    const range = Array.from({ length: 14 }, (_, i) => shares(on([torch(0, 0)], 530 + i * 10, 0, { ambient: 0 })));
    const walls = [wall('w', { x: 100, y: 0 }, { x: 100, y: 900 })];
    const lamp = torch(0, 0, { area: computeVisibility({ x: 0, y: 0 }, 600, walls) });
    const shadow = Array.from({ length: 14 }, (_, i) => shares(on([lamp], 300, -70 + i * 10, { walls })));
    for (const [name, seen] of [['range', range], ['shadow', shadow]] as const) {
      for (let i = 1; i < seen.length; i++) {
        expect(seen[i], `${name} ${i}`).toBeLessThan(seen[i - 1]! + 0.005);
        expect(seen[i - 1]! - seen[i]!, `${name} ${i}`).toBeLessThan(0.25);
      }
      // Its middle past the edge, part of it still stands in the light; none does 50 pixels, its radius, further.
      expect(seen[8], name).toBeGreaterThan(0);
      expect(seen[12], name).toBe(0);
    }
    // A light is faint at its own end, and strong beside a shadow: there half the token holds a good part of it.
    expect(shadow[0]).toBeGreaterThan(0.8);
    expect(shadow[7]).toBeGreaterThan(0.25);
    expect(shadow[10]).toBeGreaterThan(0.02);
  });

  it('never jumps among walls, wherever a token is taken', () => {
    const rand = seededRandom(7);
    for (let round = 0; round < 12; round++) {
      const at = (): { x: number; y: number } => ({ x: rand() * 800 - 400, y: rand() * 800 - 400 });
      const walls = Array.from({ length: 5 }, (_, i) => wall(`w${i}`, at(), at()));
      const from = at();
      const lamp = torch(from.x, from.y, { dim: 500, area: computeVisibility(from, 500, walls) });
      const [a, b] = [at(), at()];
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
      expect(widestStep((i) => on([lamp], a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, { walls }), 0, steps), `${round}`).toBeLessThan(0.12);
    }
  });

  it('tells nothing of a light a magical darkness swallows, unless the light is stronger', () => {
    const darkness = torch(0, 0, { key: 'dark', darkness: true, dim: 200, priority: 1 });
    expect(on([darkness, torch(120, 0)])).toBe(DAYLIGHT);
    expect(on([darkness, torch(-120, 40)])).toBe(DAYLIGHT);
    expect(on([darkness, torch(120, 0, { priority: 2 })]).lamps).toHaveLength(1);
    // Behind a wall the darkness covers nothing.
    expect(on([{ ...darkness, area: circle(0, 0, 200, 60) }, torch(200, 0)], 150).lamps).toHaveLength(1);
  });

  it('evens out between two lights, and comes from above from the one a token carries', () => {
    const between = on([torch(200, 0), torch(-200, 0)]);
    expect(Math.hypot(...side(between))).toBeLessThan(0.01);
    expect(shares(between)).toBeGreaterThan(0.9);
    expect(on([torch(0, 0)]).lamps[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('keeps the light of many lamps alike, as one that stands among them', () => {
    const three = on([torch(200, 0), torch(0, 200), torch(200, 200, { bright: 300 * Math.SQRT2 })]);
    expect(shares(three)).toBeGreaterThan(0.9);
    const [x, y] = side(three);
    expect(x).toBeGreaterThan(0.5);
    expect(y).toBeGreaterThan(0.5);
    expect(on(Array.from({ length: 12 }, (_, i) => torch(150 + i, 0))).lamps.length).toBeLessThanOrEqual(3);
  });

  it('gives way to daylight as the scene brightens, and not to a bright scene of a dark colour', () => {
    const [dark, dusk, day] = [0, 0.3, 1].map((ambient) => shares(on([torch(200, 0)], 0, 0, { ambient })));
    expect(dark).toBeGreaterThan(0.95);
    expect(dusk).toBeLessThan(dark!);
    expect(day).toBeLessThan(dusk!);
    expect(shares(on([torch(200, 0)], 0, 0, { ambient: 1, ambientColor: '#101020' }))).toBeGreaterThan(0.9);
  });

  it('takes the light of the zone it stands in', () => {
    const zones = [{ polygon: box(-300, -300, 300, 300), ambient: 1, soft: 0 }];
    expect(shares(on([torch(200, 0)], 0, 0, { ambient: 0, zones }))).toBeLessThan(0.7);
    expect(shares(on([torch(200, 0)], 320, 0, { ambient: 0, zones }))).toBeGreaterThan(0.95);
    // Without a colour of its own it has the scene's, and light over its soft edge.
    const dark = { ambient: 1, ambientColor: '#101010' };
    expect(shares(on([torch(200, 0)], 0, 0, { ...dark, zones }))).toBeCloseTo(shares(on([torch(200, 0)], 0, 0, { ...dark, zones: [{ ...zones[0]!, ambientColor: '#101010' }] })), 6);
    const wide = [{ ...zones[0]!, soft: 200 }];
    expect(shares(on([torch(200, 0)], 380, 0, { ambient: 0, zones: wide }))).toBeLessThan(shares(on([torch(200, 0)], 380, 0, { ambient: 0, zones })) - 0.1);
  });

  it('comes from the nearest side of what glows, on its shore as well as in it', () => {
    const surface = box(200, -300, 800, 300);
    const lava = torch(500, 0, { dim: 300, bright: 100, surface, area: surface, parts: areaParts(surface, 300, [], { spacing: 20, clearance: 0 }) });
    const shore = on([lava], 0, 100).lamps[0]!;
    expect(shore.x).toBeCloseTo(4, 0);
    expect(Math.abs(shore.y)).toBeLessThan(0.5);
    expect(on([lava], 500, 0).lamps[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('turns with what glows around it: only by the shores it sees, and never from one to another at once', () => {
    const glowing = (surface: { x: number; y: number }[], polygonOf: (origin: { x: number; y: number }) => { x: number; y: number }[] = (o) => circle(o.x, o.y, 300)): EngineLight =>
      torch(0, 0, { dim: 300, bright: 100, surface, area: surface, parts: areaParts(surface, 300, [], { spacing: 10, clearance: 0 }).map(({ origin }) => ({ origin, polygon: polygonOf(origin) })) });
    // Lava right and left of a bank, which the token walks along the middle of.
    const arms = [{ x: -400, y: -300 }, { x: -210, y: -300 }, { x: -210, y: 200 }, { x: 210, y: 200 }, { x: 210, y: -300 }, { x: 400, y: -300 }, { x: 400, y: 400 }, { x: -400, y: 400 }];
    expect(widestStep((x) => on([glowing(arms)], x / 10, -100), -300, 300)).toBeLessThan(0.05);
    // The left arm stands behind a wall: nothing of it shines here.
    const [lamp] = on([glowing(arms, (o) => (o.x < 0 ? box(-420, -420, -150, 420) : circle(o.x, o.y, 300)))], -60, -100).lamps;
    expect(lamp!.x).toBeGreaterThan(4);
  });

  it('comes from what glows without a jump on its shore, and past the end of a wall before it', () => {
    const surface = box(200, -300, 800, 300);
    const walls = [wall('w', { x: 100, y: 0 }, { x: 100, y: -900 })];
    const lava = (behind: readonly WallSegment[]): EngineLight => torch(500, 0, { dim: 300, bright: 100, surface, area: surface, parts: areaParts(surface, 300, behind, { spacing: 20, clearance: 0 }) });
    const open = lava([]);
    expect(widestStep((x) => on([open], x / 4, 0), 4 * 150, 4 * 250)).toBeLessThan(0.05);
    const hidden = lava(walls);
    expect(widestStep((y) => lightOn({ lights: [hidden], ambient: 0.05 }, { x: 60, y: y / 4 }, R), -4 * 120, 4 * 200)).toBeLessThan(0.05);
    expect(shares(on([hidden], 60, 150))).toBeGreaterThan(0.5);
    expect(on([hidden], 60, -200)).toBe(DAYLIGHT);
  });

  it('takes no light of a zone behind a wall', () => {
    const zones = [{ polygon: box(20, -300, 500, 300), ambient: 1, soft: 40 }];
    const walls = [wall('w', { x: 20, y: -300 }, { x: 20, y: 300 })];
    const lights = [torch(-200, 0)];
    const alone = shares(on(lights, 0, 0));
    expect(shares(on(lights, 0, 0, { zones }))).toBeLessThan(alone - 0.1);
    // The nearest of the zone lies on the wall itself: a little past it nothing is seen of it.
    expect(shares(on(lights, 0, 0, { zones: [{ ...zones[0]!, polygon: box(24, -300, 500, 300) }], walls }))).toBeCloseTo(alone, 6);
  });

  it('is little changed by a lamp that hardly reaches it', () => {
    const zones = [{ polygon: box(-900, -900, 900, 900), ambient: 0.5, soft: 0 }];
    const edge = torch(0, 40, { area: circle(0, 40, 600, 4) });
    const alone = on([edge], 0, 0, { zones }).lamps[0]!.share;
    expect(on([edge, torch(-599, 0)], 0, 0, { zones }).lamps.find(({ key }) => key === edge.key)!.share).toBeCloseTo(alone, 2);
  });

  it('asks again only of the light that changed, while the token stays', () => {
    const reaches = new Reaches();
    let asked = 0;
    const steady = Object.defineProperty(torch(200, 0), 'intensity', { enumerable: true, get: () => { asked++; return 1; } });
    const light = (x: number, tokenX = 0): TokenLight => lightOn({ lights: [steady, torch(x, 200, { key: 'carried' })], ambient: 0.05 }, { x: tokenX, y: 0 }, R, 1, reaches);
    const first = light(0);
    asked = 0;
    const moved = light(40);
    // Once to see that it is the same, not to work it out.
    expect(asked).toBeLessThanOrEqual(2);
    expect(moved.lamps.find(({ key }) => key === 'carried')).not.toEqual(first.lamps.find(({ key }) => key === 'carried'));
    expect(moved).toEqual(lightOn({ lights: [steady, torch(40, 200, { key: 'carried' })], ambient: 0.05 }, { x: 0, y: 0 }, R));
    expect(light(40, 30)).toEqual(lightOn({ lights: [steady, torch(40, 200, { key: 'carried' })], ambient: 0.05 }, { x: 30, y: 0 }, R));
  });

  it('is in a beam only where the beam falls, less toward its sides', () => {
    const beam = torch(0, 0, { cone: { facing: 0, angle: Math.PI / 3 }, edge: 60 });
    const [middle, near] = [on([beam], 200, 0), on([beam], 200, 100)].map(shares);
    expect(middle).toBeGreaterThan(0.9);
    expect(near).toBeLessThan(middle!);
    expect(on([beam], 200, 130)).toBe(DAYLIGHT);
    expect(on([beam], -200, 0)).toBe(DAYLIGHT);
  });

  // A pixel of a drag is a fiftieth of the token's radius; through a wall, out of a strong light into a weak one, it takes the most.
  it('never jumps past a wall\'s edge, into a light\'s reach, or as a third light overtakes the second', () => {
    const lights = [torch(0, 0, { area: circle(0, 0, 600, 260) }), torch(420, 500, { color: [0.2, 0.4, 1] }), torch(900, -100), torch(700, 420, { color: [0.3, 1, 0.3], dim: 500, bright: 100 })];
    expect(widestStep((x) => on(lights, x, 60), -700, 1600)).toBeLessThan(0.16);
  });

  it('never jumps on the edge of a zone or of a magical darkness', () => {
    const zones = [{ polygon: box(100, -300, 500, 300), ambient: 0.9, soft: 0 }];
    expect(widestStep((x) => on([torch(200, 200)], x, 0, { zones }), -200, 600)).toBeLessThan(0.12);
    const darkness = torch(300, 0, { key: 'dark', darkness: true, dim: 150, priority: 1 });
    expect(widestStep((x) => on([torch(200, 300), darkness], x, 0), -200, 700)).toBeLessThan(0.12);
  });

  it('skips uniform updates on flicker ticks that do not affect the token\'s own lamps', () => {
    const scene = new Container();
    const token = new Container();
    scene.addChild(token);
    const uniforms = new LampUniforms(R);
    const update = vi.spyOn(uniforms.group, 'update');
    let burn: ReadonlyMap<string, FlickerSample> | null = null;
    const near = torch(200, 0, { key: 'near' });
    const far = torch(2000, 0, { key: 'far' });
    const shown = new Set(['near', 'far']);
    lightTokens(scene, { lights: [near, far], ambient: 0.05 }, { flames: () => burn, shownLights: () => shown, texel: 1 });
    uniforms.follow(token);
    update.mockClear();

    // Unrelated distant flame flickers: this token's lamp did not change.
    burn = new Map([['far', { intensity: 1.08, radiusScale: 1.02 }]]);
    uniforms.follow(token);
    expect(update).not.toHaveBeenCalled();

    // Another tick with a new Map, still only the distant flame changing.
    burn = new Map([['far', { intensity: 0.92, radiusScale: 0.98 }]]);
    uniforms.follow(token);
    expect(update).not.toHaveBeenCalled();

    // Now the lamp that actually lights this token flickers.
    burn = new Map([['near', { intensity: 1.06, radiusScale: 1.02 }], ['far', { intensity: 0.92, radiusScale: 0.98 }]]);
    uniforms.follow(token);
    expect(update).toHaveBeenCalledTimes(1);
    update.mockClear();

    // Same sample on the token's lamp in a fresh Map still skips the upload.
    burn = new Map([['near', { intensity: 1.06, radiusScale: 1.02 }], ['far', { intensity: 1.01, radiusScale: 1.0 }]]);
    uniforms.follow(token);
    expect(update).not.toHaveBeenCalled();
  });

  it('counts of two lights as strong as each other the first as the stronger, also when their order alone changes', () => {
    const [a, b] = [torch(200, 0, { key: 'a' }), torch(-200, 0, { key: 'b' })];
    const reaches = new Reaches();
    const kept = (...lights: EngineLight[]): (string | null)[] => lightOn({ lights, ambient: 0 }, { x: 0, y: 0 }, R, 1, reaches).lamps.map(({ key }) => key);
    expect(kept(a, b)).toEqual(['a', 'b']);
    expect(kept(b, a)).toEqual(['b', 'a']);
  });

  it('skips recomputing and uploading uniforms when a moved torch stays outside the token\'s reach', () => {
    const scene = new Container();
    const token = new Container();
    scene.addChild(token);
    const uniforms = new LampUniforms(R);
    const update = vi.spyOn(uniforms.group, 'update');
    const near = torch(200, 0, { key: 'near' });
    const set = (farX: number, ambient = 0.05): void => {
      lightTokens(scene, { lights: [near, torch(farX, 0, { key: 'far' })], ambient });
    };
    set(2000);
    uniforms.follow(token);
    update.mockClear();

    // Dragging a distant torch outside reach does not re-upload this token's uniforms.
    set(2050);
    uniforms.follow(token);
    expect(update).not.toHaveBeenCalled();

    // Bringing the torch into reach or changing ambient does update.
    set(300);
    uniforms.follow(token);
    expect(update).toHaveBeenCalledTimes(1);
    update.mockClear();

    set(300, 0.8);
    uniforms.follow(token);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
