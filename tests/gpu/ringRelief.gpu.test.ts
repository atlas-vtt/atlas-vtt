import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineLight } from '../../src/app/pixi/lighting/engine/types';
import { DEPTH_PART_LABEL } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { lightTokens } from '../../src/app/pixi/token-renderer/look/depth/sceneLights';
import { heldPictureCount, holdPicture } from '../../src/app/pixi/token-renderer/look/lookPictures';
import { BUILT_IN_RING_IDS, builtInRingPicture, builtInRingRelief, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { depthLook, DepthView, type Pixels } from '../helpers/depthView';
import { ownRing, picture, solidPicture } from '../helpers/lookFixtures';

/** The rings that come with Atlas in the light of lamps, by the form of each (`builtInRingRelief`). */

vi.mock('../../src/app/pixi/token-renderer/look/lookPictures', { spy: true });

const view = new DepthView();
const lamp = (x: number, y: number): EngineLight => ({ key: 'lamp', x, y, bright: 900, dim: 1400, flame: 10, color: [1, 1, 1], intensity: 1, animation: 'none' });
const shine = (x: number, y: number): Pixels => {
  lightTokens(view.tokens, { lights: [lamp(x, y)], ambient: 0 });
  return view.at(400, 400);
};

/** The mean light of the ring's band from `from` to `to` of the token's radius, 40 degrees wide around `angle` (0 to the right, 90 down). */
const band = (pixel: Pixels, angle: number, from: number, to: number): number => {
  let [sum, count] = [0, 0];
  for (let turn = -20; turn <= 20; turn += 2) {
    const way = ((angle + turn) * Math.PI) / 180;
    for (let r = from; r <= to; r += 1) {
      const [red, green, blue] = pixel(Math.cos(way) * r, Math.sin(way) * r);
      sum += (red + green + blue) / 3;
      count++;
    }
  }
  return sum / count;
};
/** Where the outer wall lies, in points from the token's middle; the inner one by each ring's opening. */
const OUTER = [90, 95] as const;
const inner = (id: string): [number, number] => {
  const { radius } = shownBuiltInRing(id)!.opening;
  return [radius * 100 + 2, radius * 100 + 6];
};

const wear = async (id: string): Promise<Awaited<ReturnType<DepthView['token']>>> => {
  const before = heldPictureCount();
  const token = await view.token(id, depthLook({ ring: shownBuiltInRing(id)!, background: { kind: 'colour', colour: '#ffffff' }, over: null, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 1, x: 0, y: 0 } }), (pixel) => pixel(0, 0)[1] > 100 && pixel(0, 0)[0] < 90);
  expect(heldPictureCount()).toBeGreaterThan(before);
  // The form of the ring comes as a picture of its own.
  await expect.poll(() => band(shine(500, 500), 45, ...OUTER) - band(shine(-500, -500), 45, ...OUTER), { timeout: 5000 }).toBeGreaterThan(50);
  lightTokens(view.tokens, null);
  return token;
};

beforeAll(() => view.init());
beforeEach(() => {
  view.start();
  view.looks.files.set('dot.png', picture(64, 64, (context) => { context.fillStyle = '#00ff00'; context.fillRect(24, 24, 16, 16); }));
});
afterEach(() => {
  lightTokens(view.tokens, null);
  view.end();
});

describe.each(BUILT_IN_RING_IDS)('the ring %s in the light', (id) => {
  it('is lit on the walls that face a lamp, wherever it stands', async () => {
    await wear(id);
    for (const angle of [45, 135, 225, 315]) {
      const way = (angle * Math.PI) / 180;
      const pixel = shine(500 * Math.cos(way), 500 * Math.sin(way));
      // The outer wall on the lamp's side, and across the ring the inner one.
      expect(band(pixel, angle, ...OUTER), `outer, lamp at ${angle}`).toBeGreaterThan(band(pixel, angle + 180, ...OUTER) * 1.4);
      expect(band(pixel, angle + 180, ...inner(id)), `inner, lamp at ${angle}`).toBeGreaterThan(band(pixel, angle, ...inner(id)) * 1.25);
    }
  });

  it('is as painted by daylight, and lit from the top left however it is turned', async () => {
    const token = await wear(id);
    const day = view.at(400, 400);
    const image = new Image();
    image.src = builtInRingPicture(id)!;
    await image.decode();
    const canvas = new OffscreenCanvas(200, 200);
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, 200, 200);
    const painted: Pixels = (dx, dy) => { const [r, g, b] = context.getImageData(Math.round(100 + dx), Math.round(100 + dy), 1, 1).data; return [r!, g!, b!]; };
    for (const angle of [0, 90, 180, 270]) expect(Math.abs(band(day, angle, 86, 94) - band(painted, angle, 86, 94)), `${angle}`).toBeLessThan(9);
    // A token turned upside down: its picture's light would come from the bottom right.
    view.factory.updateTokenRotation(token, 180);
    const turned = view.at(400, 400);
    expect(band(turned, 225, ...OUTER)).toBeGreaterThan(band(turned, 45, ...OUTER) * 1.2);
  });
});

describe('a ring that brings no form', () => {
  const plain = (stroke: string): string => picture(256, 256, (context) => { context.strokeStyle = stroke; context.lineWidth = 30; context.beginPath(); context.arc(128, 128, 112, 0, Math.PI * 2); context.stroke(); });
  const wearOwn = async (look: Partial<Parameters<typeof depthLook>[0]> = {}, colour = '#808890'): Promise<Awaited<ReturnType<DepthView['token']>>> => {
    view.looks.files.set('own.png', plain(colour));
    const ring = ownRing('own.png', { opening: { x: 0, y: 0, radius: 0.76 } });
    const bright = colour === '#ffffff' ? 255 : 136;
    return view.deepToken('own', depthLook({ ring, background: { kind: 'colour', colour: '#ffffff' }, over: null, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 1, x: 0, y: 0 }, ...look }), (pixel) => pixel(0, 0)[1] > 100 && Math.abs(band(pixel, 0, 84, 90) - bright) < 12);
  };

  it('is lit by the form read from its picture, wherever the lamp stands, and as painted by daylight', async () => {
    await wearOwn();
    const day = view.at(400, 400);
    for (const angle of [0, 90, 180, 270]) expect(Math.abs(band(day, angle, 84, 90) - 136)).toBeLessThan(8);
    for (const angle of [45, 135, 225, 315]) {
      const way = (angle * Math.PI) / 180;
      const pixel = shine(500 * Math.cos(way), 500 * Math.sin(way));
      expect(band(pixel, angle, 92, 97), `outer, lamp at ${angle}`).toBeGreaterThan(band(pixel, angle + 180, 92, 97) * 1.4);
      expect(band(pixel, angle + 180, 78, 82), `inner, lamp at ${angle}`).toBeGreaterThan(band(pixel, angle, 78, 82) * 1.25);
    }
  });

  it('stays as it is painted however it is turned by daylight, where no light is painted on it', async () => {
    const token = await wearOwn();
    for (const turn of [90, 180, 270]) {
      view.factory.updateTokenRotation(token, turn);
      const pixel = view.at(400, 400);
      for (const angle of [45, 135, 225, 315]) expect(Math.abs(band(pixel, angle, 84, 97) - 136), `turned ${turn}, at ${angle}`).toBeLessThan(10);
    }
  });

  it('shows its own picture from the start, flat until its form is read, and no other ring', async () => {
    const source = holdPicture(plain('#2040ff'));
    await source.settled;
    view.looks.files.set('own.png', plain('#2040ff'));
    const seen: boolean[] = [];
    const ring = ownRing('own.png', { opening: { x: 0, y: 0, radius: 0.76 } });
    await view.token('own', depthLook({ ring, over: null, background: { kind: 'colour', colour: '#ffffff' }, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 1, x: 0, y: 0 } }), (pixel) => {
      const [red, , blue] = pixel(0, 87);
      seen.push(blue > red + 100);
      return seen.length > 3;
    });
    expect(seen).not.toContain(false);
    source.release();
  });

  it('gives a white ring no grey of its own by daylight', async () => {
    await wearOwn({}, '#ffffff');
    expect(band(view.at(400, 400), 90, 84, 92)).toBeGreaterThan(250);
  });

  it('throws the same shadow on the map however small the art within it is', async () => {
    const shadow = async (scale: number): Promise<number[]> => {
      view.looks.files.set('full.png', solidPicture('#00ff00'));
      await wearOwn({ art: { picture: { kind: 'vault', path: 'full.png' }, scale, x: 0, y: 0 } });
      const pixel = shine(400, -400);
      const seen = Array.from({ length: 12 }, (_, i) => { const r = (103 + 3 * i) * Math.SQRT1_2; const [red, green, blue] = pixel(-r, r); return (red + green + blue) / 3; });
      lightTokens(view.tokens, null);
      view.end();
      view.start();
      return seen;
    };
    const [large, small] = [await shadow(1.4), await shadow(0.7)];
    expect(large[0]).toBeLessThan(150);
    large.forEach((light, i) => expect(Math.abs(light - small[i]!), `${103 + 3 * i} points out`).toBeLessThan(13));
  });
});

it('never shows a ring in another light until its form has come', async () => {
  const id = BUILT_IN_RING_IDS[1]!;
  lightTokens(view.tokens, { lights: [lamp(500, 500)], ambient: 0 });
  // Its form comes late, as from a slow disk.
  const { holdPicture: load } = await vi.importActual<{ holdPicture: typeof holdPicture }>('../../src/app/pixi/token-renderer/look/lookPictures');
  vi.mocked(holdPicture).mockImplementation((url) => {
    const hold = load(url);
    if (url !== builtInRingRelief(id)!.picture) return hold;
    let late = false;
    const settled = hold.settled.then(() => new Promise<void>((done) => { setTimeout(() => { late = true; done(); }, 400); }));
    return { get texture() { return late ? hold.texture : null; }, get failed() { return hold.failed; }, settled, dyed: hold.dyed, release: hold.release };
  });
  const seen: number[] = [];
  const look = depthLook({ ring: shownBuiltInRing(id)!, background: null, over: null, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 1, x: 0, y: 0 } });
  await view.token('new', look, (pixel) => {
    const [near, far] = [band(pixel, 45, ...OUTER), band(pixel, 225, ...OUTER)];
    // The page behind is white, also just within the slim ring on its lit side, where the wide one that stands in until it has loaded lies.
    if (near < 235 && far < 235 && band(pixel, 225, 73, 76) > 235) seen.push(near - far);
    return seen.length > 5;
  });
  vi.mocked(holdPicture).mockReset();
  for (const lead of seen) expect(lead).toBeGreaterThan(40);
});

it('keeps its ring while the form of it loads, as a token is turned to 3D', async () => {
  const id = BUILT_IN_RING_IDS[1]!;
  const look = depthLook({ ring: shownBuiltInRing(id)!, background: null, over: null, depth: false, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 1, x: 0, y: 0 } });
  const ringed = (pixel: Pixels): boolean => band(pixel, 45, ...OUTER) < 200 && band(pixel, 225, ...OUTER) < 200;
  // Its picture is here from the start, so no other ring stands in.
  const slim = holdPicture(builtInRingPicture(id)!);
  await slim.settled;
  const token = await view.token('turned', look, ringed);
  const { holdPicture: load } = await vi.importActual<{ holdPicture: typeof holdPicture }>('../../src/app/pixi/token-renderer/look/lookPictures');
  let arrive = (): void => undefined;
  vi.mocked(holdPicture).mockImplementation((url) => {
    const hold = load(url);
    if (url !== builtInRingRelief(id)!.picture) return hold;
    let here = false;
    const settled = hold.settled.then(() => new Promise<void>((done) => { arrive = () => { here = true; done(); }; }));
    return { get texture() { return here ? hold.texture : null; }, get failed() { return hold.failed; }, settled, dyed: hold.dyed, release: hold.release };
  });
  const deep = (): boolean => token.getChildByLabel(DEPTH_PART_LABEL, true) !== null;
  view.looks.set('turned', { ...look, depth: true });
  view.factory.createTokenRing(token, null);
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  // Flat until then, and never without its ring.
  expect([ringed(view.at(400, 400)), deep()]).toEqual([true, false]);
  arrive();
  await expect.poll(deep).toBe(true);
  expect(ringed(view.at(400, 400))).toBe(true);
  slim.release();
  vi.mocked(holdPicture).mockReset();
});

it('shows no wall on the side of a ring that is turned away', async () => {
  const isRedAt = (pixel: Pixels, dx: number): boolean => { const [r, g, b] = pixel(dx, 0); return r > 200 && g < 60 && b < 60; };
  const row = Array.from({ length: 390 }, (_, i) => i - 390);
  await view.token('red', depthLook({ over: null, background: { kind: 'colour', colour: '#ffffff' }, art: { picture: { kind: 'vault', path: 'dot.png' }, scale: 0.4, x: 0, y: 0 } }), (shown) => row.some((dx) => isRedAt(shown, dx)), 3);
  // Near the right edge of the view: along its middle row the left inner edge goes from the ring's red straight to the paper.
  const pixel = view.at(1600, 540, { width: 1920, height: 1080 });
  const edge = row.filter((dx) => isRedAt(pixel, dx)).at(-1)!;
  const dark = Array.from({ length: 14 }, (_, i) => pixel(edge + 1 + i, 0)).filter(([r, g, b]) => r < 190 && r > g + 30 && r > b + 30);
  expect(dark.length).toBeLessThanOrEqual(1);
});

it('knows the form of the rings that come with Atlas only', () => {
  for (const id of BUILT_IN_RING_IDS) expect(builtInRingRelief(id)!.picture).not.toBe(builtInRingPicture(id));
  expect(builtInRingRelief('some-ring')).toBeNull();
});
