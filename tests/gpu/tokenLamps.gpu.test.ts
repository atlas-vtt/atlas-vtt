import { CanvasSource, Texture } from 'pixi.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineLight } from '../../src/app/pixi/lighting/engine/types';
import type { FlickerSample } from '../../src/app/pixi/lighting/lightFlicker';
import { lightOn } from '../../src/app/pixi/token-renderer/look/depth/lamps';
import { depthPart } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { paintedShade, type PaintedShade } from '../../src/app/pixi/token-renderer/look/depth/paintedShade';
import { lightTokens, shadeTokens } from '../../src/app/pixi/token-renderer/look/depth/sceneLights';
import type { TokenShadows } from '../../src/app/lighting/lightingQuality';
import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { layOutLook, type LookBox } from '../../src/app/tokenLooks/lookLayout';
import { PORTRAIT_FOOTPRINT } from '../../src/app/tokenLooks/portraitLayout';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import { depthLook, DepthView, isRed, type Pixels, type Rgb } from '../helpers/depthView';
import { ownRing, picture } from '../helpers/lookFixtures';

/** The light of a scene's lamps on tokens drawn with depth, read as pixels. */
vi.mock('../../src/app/pixi/token-renderer/look/depth/lamps', { spy: true });

const view = new DepthView();
const WHITE = { kind: 'colour', colour: '#ffffff' } as const;
const lamp = (x: number, y = 0, changes: Partial<EngineLight> = {}): EngineLight => ({ key: 'lamp', x, y, bright: 600, dim: 900, flame: 10, color: [1, 0.3, 0.05], intensity: 1, animation: 'none', ...changes });
/** The store keeps a zone's outline while the zone itself is made anew. */
const corner = [{ x: 900, y: 900 }, { x: 990, y: 900 }, { x: 990, y: 990 }];
const shine = (...lights: EngineLight[]): Pixels => {
  // As the lighting hands them on: new lists each time it looks.
  lightTokens(view.tokens, { lights, ambient: 0, zones: [{ polygon: corner, ambient: 1, soft: 0 }] });
  return view.at(400, 400);
};
const light = ([r, g, b]: Rgb): number => (r + g + b) / 3;

const paint = (name: string, draw: (context: CanvasRenderingContext2D) => void): void => {
  view.looks.files.set(name, picture(256, 256, draw));
};
const disc = (radius: number, colour = '#808080') => (context: CanvasRenderingContext2D): void => {
  context.fillStyle = colour;
  context.beginPath();
  context.arc(128, 128, radius, 0, Math.PI * 2);
  context.fill();
};
const art = (path: string): ShownLook['art'] => ({ picture: { kind: 'vault', path }, scale: 1.2, x: 0, y: 0 });
const isDisc = ([r, g, b]: Rgb): boolean => r < 170 && Math.abs(r - g) < 8 && Math.abs(r - b) < 8;
/** The paper's own warm white, shaded or not. */
const isPaper = ([r, , b]: Rgb): boolean => r > 90 && r < 215 && r > b * 1.04;
/** The grey disc in the middle has come, and with it the ring around. */
const discIn = (pixel: Pixels): boolean => isRed(pixel(0, -85)) && isDisc(pixel(0, 0));

beforeAll(() => view.init());
beforeEach(() => {
  view.start();
  paint('disc.png', disc(60));
  paint('dot.png', disc(26));
});
afterEach(() => {
  lightTokens(view.tokens, null);
  shadeTokens(view.tokens, 'fine');
  view.end();
});

describe('a token in the light of lamps', () => {
  it('is lit from where a lamp stands, in its colour, and as by day again without', async () => {
    await view.deepToken('lit', depthLook({ over: null, background: WHITE, art: art('disc.png') }), discIn);
    const day = view.at(400, 400);
    const [fromLeft, fromRight] = [shine(lamp(-300)), shine(lamp(300))];
    expect(fromLeft(-38, 0)[0]).toBeGreaterThan(fromLeft(38, 0)[0] + 30);
    expect(fromRight(38, 0)[0]).toBeGreaterThan(fromRight(-38, 0)[0] + 30);
    // Lit in orange: more red than blue, where the disc is grey by day.
    expect(fromLeft(-38, 0)[0] - fromLeft(-38, 0)[2]).toBeGreaterThan(7);
    lightTokens(view.tokens, null);
    const again = view.at(400, 400);
    for (const dx of [-60, -38, 0, 38, 60]) expect(again(dx, 0)).toEqual(day(dx, 0));
  });

  it('throws its shadow away from the lamp, all the way round, and longer from a lower lamp', async () => {
    await view.deepToken('dot', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const around = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
    for (const [x, y] of around) {
      const pixel = shine(lamp(x * 260, y * 260));
      const at = (side: number): number => light(pixel(side * x * 32, side * y * 32));
      expect(at(-1), `${x}, ${y}`).toBeLessThan(at(1) - 60);
    }
    // Past where a near lamp's shadow ends.
    const far = (x: number): number => light(shine(lamp(x))(-34, 0));
    expect(far(500)).toBeLessThan(far(90) - 40);
  });

  it('has a shadow of each lamp, which takes only that lamp\'s light away', async () => {
    await view.deepToken('two', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const pixel = shine(lamp(-260, 0, { key: 'red', color: [1, 0.05, 0.05] }), lamp(260, 0, { key: 'blue', color: [0.05, 0.05, 1] }));
    const [left, right] = [pixel(-32, 0), pixel(32, 0)];
    // The right lies in the red lamp's shade and keeps the blue lamp's light.
    expect(right[2] - right[0]).toBeGreaterThan(8);
    expect(left[0] - left[2]).toBeGreaterThan(8);
  });

  it('throws shadows on the map past its ring, on the far side only', async () => {
    await view.deepToken('ringed', depthLook({ background: WHITE }), (pixel) => isRed(pixel(0, -85)));
    const pixel = shine(lamp(0, -500));
    expect(light(pixel(0, 106))).toBeLessThan(200);
    expect(light(pixel(0, -112))).toBeGreaterThan(light(pixel(0, 106)) + 30);
    // The ringless figure's reaches further than the square it is drawn in by day.
    view.empty();
    await view.deepToken('figure', depthLook({ ring: null, background: null, over: null, art: { ...art('disc.png'), scale: 2.1 } }), (p) => light(p(0, 0)) < 160 && light(p(0, 60)) < 160);
    const far = shine(lamp(-700));
    const out = [102, 108, 114, 120, 126].map((dx) => light(far(dx, 0)));
    expect(out[1]).toBeLessThan(150);
    // Darkest beside the figure, and never lighter in its middle than toward its end.
    for (let i = 1; i < out.length; i++) expect(out[i]!).toBeGreaterThanOrEqual(out[i - 1]! - 2);
  });

  it('throws the shadow of a thin part on its ring and past it on the map', async () => {
    // A blade that reaches over the ring to the right, 7 points wide on the map.
    paint('blade.png', (context) => { context.fillStyle = '#00ff00'; context.fillRect(20, 126, 236, 5); });
    paint('pale.png', (context) => { context.strokeStyle = '#ffffff'; context.lineWidth = 38; context.beginPath(); context.arc(128, 128, 109, 0, Math.PI * 2); context.stroke(); });
    const ring = ownRing('pale.png', { opening: { x: 0, y: 0, radius: 0.7 } });
    await view.deepToken('blade', depthLook({ ring, background: WHITE, art: { ...art('blade.png'), scale: 1.4 } }), (pixel) => pixel(120, 0)[1] > pixel(120, 0)[0] + 60);
    const lit = (level: TokenShadows): Pixels => { shadeTokens(view.tokens, level); return shine(lamp(0, -400)); };
    const darkest = (pixel: Pixels, dx: number): number => Math.min(...Array.from({ length: 30 }, (_, i) => pixel(dx, 7 + i)).filter(([r, g]) => g < r + 20).map(light));
    const [fine, coarse] = [lit('fine'), lit('coarse')];
    // On the ring, by the ring's own brightness a little further along it, and on the white map.
    expect(darkest(fine, 88)).toBeLessThan(light(fine(82, -34)) - 50);
    expect(darkest(fine, 124)).toBeLessThan(235);
    expect(darkest(coarse, 124)).toBeGreaterThan(darkest(fine, 124) + 12);
    // The setting holds by day too, for whoever has no lighting.
    const day = (level: TokenShadows): Pixels => { shadeTokens(view.tokens, level); lightTokens(view.tokens, null); return view.at(400, 400); };
    expect(darkest(day('coarse'), 88)).toBeGreaterThan(darkest(day('fine'), 88) + 30);
  });

  it('has one shadow of all lamps together unless each may have its own', async () => {
    await view.deepToken('one', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const both = (level: TokenShadows): Pixels => { shadeTokens(view.tokens, level); return shine(lamp(-260, 0, { key: 'a' }), lamp(260, 0, { key: 'b' })); };
    const [fine, medium] = [both('fine'), both('medium')];
    // Two lamps on either side: a shadow on each, or one right under the dot.
    for (const dx of [-32, 32]) expect(light(fine(dx, 0))).toBeLessThan(light(medium(dx, 0)) - 25);
  });

  it('draws a 3D token flat when token shadows are off, back and forth, lit or unlit, leaving the look untouched', async () => {
    const flat = await view.token('flat', depthLook({ depth: false }), (pixel) => isRed(pixel(0, -85)));
    const expected = view.at(650, 400);
    flat.visible = false;
    const look = depthLook({ depth: true });
    await view.deepToken('deep', look, (pixel) => isRed(pixel(0, -85)));
    // Lit and unlit at Off: identical to the flat drawing, with no parallax or 3D shadow.
    shadeTokens(view.tokens, 'off');
    expect(look.depth).toBe(true);
    const unlitOff = view.at(650, 400);
    lightTokens(view.tokens, { lights: [lamp(-300)], ambient: 0 });
    const litOff = view.at(650, 400);
    for (const [dx, dy] of [[-85, 0], [0, 0], [85, 0], [110, 0], [0, 108]] as const) {
      expect(unlitOff(dx, dy), `unlit ${dx},${dy}`).toEqual(expected(dx, dy));
      expect(litOff(dx, dy), `lit ${dx},${dy}`).toEqual(expected(dx, dy));
    }
    // Switching back to 3D restores the shadow immediately.
    shadeTokens(view.tokens, 'fine');
    expect(light(view.at(650, 400)(108, 0))).toBeLessThan(light(expected(108, 0)) - 20);
  });

  it('tells nothing of a lamp the light map does not show', async () => {
    await view.deepToken('walled', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const day = view.at(400, 400);
    let shown: ReadonlySet<string> = new Set();
    lightTokens(view.tokens, { lights: [lamp(-260)], ambient: 0 }, { flames: () => null, shownLights: () => shown, texel: 1 });
    const dark = view.at(400, 400);
    for (const dx of [-60, -32, 0, 32, 60]) expect(dark(dx, 0)).toEqual(day(dx, 0));
    shown = new Set(['lamp']);
    expect(light(view.at(400, 400)(32, 0))).toBeLessThan(light(day(32, 0)) - 60);
  });

  it('throws a shadow to one side of a light it carries itself, and none all round it', async () => {
    await view.deepToken('carrier', depthLook({ background: WHITE }), (pixel) => isRed(pixel(0, -85)));
    const pixel = shine(lamp(0));
    // How much of the light is gone on the map, 4 to 24 points past the ring, a quarter turn wide around `angle`.
    const shade = (angle: number): number => {
      let sum = 0;
      for (let turn = -3; turn <= 3; turn++) for (let r = 104; r <= 124; r += 4) sum += 255 - light(pixel(r * Math.cos(angle + (turn * Math.PI) / 24), r * Math.sin(angle + (turn * Math.PI) / 24)));
      return sum / 42;
    };
    // Daylight falls to the lower right (`SUN_FALL`), and so does this.
    const away = Math.atan2(0.8, 0.6);
    expect(shade(away)).toBeGreaterThan(12);
    expect(shade(away + Math.PI)).toBeLessThan(shade(away) / 4);
  });

  it('ends no shadow at the square it is drawn in', async () => {
    paint('wide.png', (context) => { context.fillStyle = '#00ff00'; context.fillRect(0, 104, 256, 48); });
    await view.deepToken('wide', depthLook({ background: WHITE, art: { ...art('wide.png'), scale: 1.5 } }), (pixel) => isRed(pixel(0, -85)) && pixel(130, 0)[1] > 200);
    for (const x of [0, -60, -300]) {
      const pixel = shine(lamp(x));
      const along = Array.from({ length: 220 }, (_, i) => light(pixel(152 + i, 0)));
      expect(Math.max(...along.slice(1).map((value, i) => Math.abs(value - along[i]!))), `${x}`).toBeLessThan(40);
      expect(along.at(-1)).toBe(255);
    }
  });

  it('casts the shadow of art in every part of an opening that is no circle', async () => {
    const wide = (context: CanvasRenderingContext2D): void => {
      context.fillStyle = '#ff0000';
      context.fillRect(0, 0, 256, 256);
      context.clearRect(26, 84, 204, 88);
    };
    const mask = (context: CanvasRenderingContext2D): void => { context.fillStyle = '#ffffff'; context.fillRect(26, 84, 204, 88); };
    paint('box.png', wide);
    paint('mask.png', mask);
    paint('dots.png', (context) => { context.fillStyle = '#808080'; for (const x of [128, 200]) { context.beginPath(); context.arc(x, 128, 12, 0, Math.PI * 2); context.fill(); } });
    const ring = ownRing('box.png', { opening: { x: 0, y: 0, radius: 88 / 256 }, shape: { kind: 'vault', path: 'mask.png' } });
    await view.deepToken('box', depthLook({ ring, over: null, background: WHITE, art: { ...art('dots.png'), scale: 1 } }), (pixel) => isRed(pixel(0, -60)) && light(pixel(0, 0)) < 160 && light(pixel(56, 0)) < 160);
    const pixel = shine(lamp(0, -300));
    // Below each dot, away from the lamp.
    expect(light(pixel(0, 13))).toBeLessThan(170);
    expect(light(pixel(56, 13))).toBeLessThan(170);
    expect(light(pixel(28, 13))).toBeGreaterThan(200);
  });

  it('throws the shadow of a figure that moves on the map too', () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#808080';
    context.fillRect(28, 28, 200, 200);
    const texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
    const { view: figure } = depthPart({ radius: 100, art: { texture, box: { x: -128, y: -128, width: 256, height: 256 } }, moves: true, back: null, ring: null, clip: null, shape: null, over: null });
    view.tokens.addChild(figure);
    const pixel = shine(lamp(-500));
    expect(light(pixel(-112, 0))).toBeGreaterThan(240);
    expect(light(pixel(110, 0))).toBeLessThan(170);
    figure.destroy();
    texture.destroy(true);
  });

  /** A picture painted by `draw`, and a way to paint it anew. */
  const canvasPicture = (width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): { texture: Texture; again: (next: typeof draw) => void } => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [width, height];
    const context = canvas.getContext('2d')!;
    draw(context);
    const texture = new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
    return { texture, again: (next) => { context.clearRect(0, 0, width, height); next(context); texture.source.update(); } };
  };
  const whole = { x: -100, y: -100, width: 200, height: 200 };

  it('throws the shadow of a picture stretched to a square as of a square one', () => {
    const shade = (width: number): number[] => {
      const { texture } = canvasPicture(width, 256, (context) => { context.fillStyle = '#808080'; context.fillRect(width * 0.3, 256 * 0.4, width * 0.4, 256 * 0.2); });
      const { view: figure } = depthPart({ radius: 100, art: { texture, box: whole }, moves: false, back: null, ring: null, clip: null, shape: null, over: null });
      view.tokens.addChild(figure);
      const pixel = shine(lamp(0, -400));
      figure.destroy();
      texture.destroy(true);
      return Array.from({ length: 30 }, (_, i) => light(pixel(0, 22 + i)));
    };
    const [square, wide] = [shade(256), shade(512)];
    // How round a figure is goes by its own picture, so the two are not the same to the last.
    for (const shadow of [square, wide]) expect(Math.min(...shadow)).toBeLessThan(150);
    expect(Math.max(...wide.map((value, i) => Math.abs(value - square[i]!)))).toBeLessThan(40);
  });

  /** How far two pictures of the token are apart at most, over 200 points around its middle. */
  const apart = (a: Pixels, b: Pixels): number => {
    let most = 0;
    for (let y = -100; y < 100; y += 3) for (let x = -100; x < 100; x += 3) most = Math.max(most, Math.abs(light(a(x, y)) - light(b(x, y))));
    return most;
  };

  it('keeps the grain of its art as a light that hardly shines on it comes in', () => {
    const { texture } = canvasPicture(256, 256, (context) => { for (let i = 0; i < 32; i++) { context.fillStyle = i % 2 ? '#404040' : '#b0b0b0'; context.fillRect(i * 8, 0, 8, 256); } });
    const { view: figure } = depthPart({ radius: 100, art: { texture, box: whole }, moves: false, back: null, ring: null, clip: null, shape: null, over: null });
    view.tokens.addChild(figure);
    const lit = (...lights: EngineLight[]): Pixels => { lightTokens(view.tokens, { lights, ambient: 0.4 }); return view.at(400, 400); };
    const faint = (key: string, y: number): EngineLight => lamp(0, y, { key, dim: 800, bright: 400 });
    const none = lit();
    const one = lit(faint('a', -799.99));
    expect(apart(none, one)).toBeLessThan(2);
    const strong = lamp(-200, 0, { key: 'strong' });
    expect(apart(lit(strong), lit(strong, faint('b', 799.99)))).toBeLessThan(2);
    figure.destroy();
    texture.destroy(true);
  });

  it('throws the shadow of the smallest detail', () => {
    const dot = canvasPicture(256, 256, (context) => { context.fillStyle = '#ff0000'; context.fillRect(126, 126, 5, 5); });
    const paper = canvasPicture(8, 8, (context) => { context.fillStyle = '#ffffff'; context.fillRect(0, 0, 8, 8); });
    const { view: figure } = depthPart({ radius: 100, art: { texture: dot.texture, box: whole }, moves: false, back: { texture: paper.texture, box: whole, tint: 0xffffff, painted: null }, ring: null, clip: null, shape: null, over: null });
    view.tokens.addChild(figure);
    const pixel = shine(lamp(-300));
    expect(Math.min(...Array.from({ length: 12 }, (_, i) => light(pixel(4 + i, 2))))).toBeLessThan(240);
    figure.destroy();
    for (const { texture } of [dot, paper]) texture.destroy(true);
  });

  it.each([['a small flat ring', 0.25, 1], ['a wide opening in a smaller ring', 1, 0.8]])('draws %s whole and once', (_name, span, scale) => {
    const [half, tall] = [200 * span, 100 * span];
    const frame = { x: -half, y: -tall, width: 2 * half, height: 2 * tall };
    const ring = canvasPicture(256, 128, (context) => { context.fillStyle = 'rgba(255, 0, 0, 0.5)'; context.fillRect(0, 0, 256, 128); context.clearRect(4, 4, 248, 120); });
    const plate = canvasPicture(256, 128, (context) => { context.fillStyle = '#ffffff'; context.fillRect(4, 4, 248, 120); });
    const art = canvasPicture(256, 128, (context) => { context.fillStyle = 'rgba(128, 128, 128, 0.5)'; context.fillRect(0, 0, 256, 128); });
    const small = { x: frame.x * scale, y: frame.y * scale, width: frame.width * scale, height: frame.height * scale };
    const { view: token } = depthPart({
      radius: 100, art: { texture: art.texture, box: frame }, moves: false, back: null, clip: { box: frame }, shape: plate.texture, over: null,
      ring: { texture: ring.texture, box: small, tint: 0xffffff, rim: { x: 0, y: 0, radius: tall * scale, meets: tall * scale }, clear: false, moves: false, relief: null },
    });
    view.tokens.addChild(token);
    lightTokens(view.tokens, null);
    const pixel = view.at(400, 400);
    // Half clear grey on white all over the opening, and nowhere twice as dark.
    for (const x of [-0.9, -0.6, -0.26, 0, 0.26, 0.6, 0.9]) for (const y of [-0.7, -0.24, 0.24, 0.7]) {
      const at = light(pixel(x * half, y * tall));
      expect(at, `${x}, ${y}`).toBeGreaterThan(172);
      expect(at, `${x}, ${y}`).toBeLessThan(215);
    }
    token.destroy();
    for (const { texture } of [ring, plate, art]) texture.destroy(true);
  });

  it('lets the shadow of a ring that moves follow it', () => {
    const knob = (x: number) => (context: CanvasRenderingContext2D): void => { context.fillStyle = '#ff0000'; context.beginPath(); context.arc(x, 128, 20, 0, Math.PI * 2); context.fill(); };
    const ring = canvasPicture(256, 256, knob(40));
    const clear = canvasPicture(8, 8, () => undefined);
    const { view: token } = depthPart({
      radius: 100, art: { texture: clear.texture, box: whole }, moves: false, back: null, clip: { radius: 60 }, shape: null, over: null,
      ring: { texture: ring.texture, box: whole, tint: 0xffffff, rim: { x: 0, y: 0, radius: 60, meets: 60 }, clear: false, moves: true },
    });
    view.tokens.addChild(token);
    // Below the knob on either side, away from the lamp.
    const below = (): number[] => { const pixel = shine(lamp(0, -400)); return [-69, 69].map((x) => light(pixel(x, 20))); };
    const [left, right] = below();
    ring.again(knob(216));
    const [leftAfter, rightAfter] = below();
    expect(left).toBeLessThan(right! - 40);
    expect(rightAfter).toBeLessThan(leftAfter! - 40);
    token.destroy();
    for (const { texture } of [ring, clear]) texture.destroy(true);
  });

  // A vellum is painted for the token's portrait, where a built-in ring covers more of it than on a large token.
  it.each([[1, 1], [3, 2]])('gives back the paper a painted shadow darkened, and shades it by the lamp instead, on a token of %d cells', async (cells, size) => {
    const shown = (name: string, depth: boolean): ShownLook => depthLook({ depth, over: null, ring: shownBuiltInRing(IRON_RING_ID)!, background: { kind: 'picture', picture: { kind: 'vault', path: name } }, art: art('disc.png') });
    const box = (part: string): LookBox => layOutLook(shown('', true), PORTRAIT_FOOTPRINT, { width: 256, height: 256 }).parts.find((entry) => entry.part === part)!.box;
    const cast = (60 * box('art').width) / box('background').width;
    const paper = (strength: number) => (context: CanvasRenderingContext2D): void => {
      context.fillStyle = '#d0ccc0';
      context.fillRect(0, 0, 256, 256);
      const shadow = (alpha: number, blur: number, down: number): void => {
        context.filter = `blur(${blur * 256}px)`;
        context.fillStyle = `rgba(0, 0, 0, ${alpha * strength})`;
        context.beginPath();
        context.arc(128, 128 + down * 256, cast, 0, Math.PI * 2);
        context.fill();
        context.filter = 'none';
      };
      shadow(0.4, 16 / 768, 0.014);
      shadow(0.18, 6 / 768, 0);
    };
    paint('painted.png', paper(1));
    paint('clean.png', paper(0));
    // Close beside the art, all around.
    const beside = async (name: string, depth: boolean): Promise<number[]> => {
      await view.token(name, shown(name, depth), (pixel) => isDisc(pixel(0, 0)) && isPaper(pixel(0, -66 * cells)), size);
      const pixel = shine(lamp(-110 * cells));
      view.empty();
      lightTokens(view.tokens, null);
      return Array.from({ length: 12 }, (_, i) => light(pixel(60 * cells * Math.cos((i * Math.PI) / 6), 60 * cells * Math.sin((i * Math.PI) / 6))));
    };
    const darker = (a: number[], b: number[]): number => Math.max(...a.map((value, i) => Math.abs(value - b[i]!)));
    expect(darker(await beside('painted.png', false), await beside('clean.png', false))).toBeGreaterThan(14);
    const [painted, clean] = [await beside('painted.png', true), await beside('clean.png', true)];
    expect(darker(painted, clean)).toBeLessThan(6);
    expect(painted[0]).toBeLessThan(painted[6]! - 20);
  });

  it('measures a painted shadow once for each way art lies on it, however many tokens share it', () => {
    const texture = (side: number): CanvasSource => new CanvasSource({ resource: Object.assign(document.createElement('canvas'), { width: side, height: side }) });
    const [back, art] = [texture(64), texture(32)];
    const place = (scale: number, inset: number): PaintedShade | null => paintedShade(back, art, { back: { x: 0, y: 0, width: 100 * scale, height: 100 * scale }, art: { x: inset * scale, y: inset * scale, width: 60 * scale, height: 60 * scale } });
    const read = vi.spyOn(CanvasRenderingContext2D.prototype, 'getImageData');
    for (let i = 0; i < 5; i++) for (const scale of [1, 2, 0.7]) for (const inset of [10, 20]) place(scale, inset);
    // Two pictures read for each of the two places.
    expect(read).toHaveBeenCalledTimes(4);
    read.mockRestore();
    back.destroy();
    art.destroy();
  });

  it('moves with the flame of a lamp', async () => {
    await view.deepToken('flame', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const burn: { now: ReadonlyMap<string, FlickerSample> | null } = { now: null };
    lightTokens(view.tokens, { lights: [lamp(-260)], ambient: 0 }, { flames: () => burn.now, shownLights: () => null, texel: 1 });
    const shade = (): number[] => {
      const pixel = view.at(400, 400);
      return Array.from({ length: 30 }, (_, i) => light(pixel(30 + i, 12)));
    };
    const steady = shade();
    burn.now = new Map([['lamp', { intensity: 1.1, radiusScale: 1.03 }]]);
    const flared = shade();
    const most = Math.max(...flared.map((value, i) => Math.abs(value - steady[i]!)));
    expect(most).toBeGreaterThan(2);
    expect(most).toBeLessThan(70);
    burn.now = null;
    expect(shade()).toEqual(steady);
  });

  it('works its light out only when its own place or the lights changed', async () => {
    await view.deepToken('still', depthLook(), (pixel) => isRed(pixel(0, -85)));
    const worked = vi.mocked(lightOn);
    worked.mockClear();
    shine(lamp(200));
    const once = worked.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    // Equal lights in a new list, as when another token is dragged, and a pan.
    shine(lamp(200));
    view.at(300, 500);
    expect(worked.mock.calls.length).toBe(once);
    view.tokens.children.at(-1)!.scale.set(1.5);
    view.at(400, 400);
    expect(worked.mock.calls.length).toBe(once + 1);
    shine(lamp(210));
    expect(worked.mock.calls.length).toBe(once + 2);
  });

  it('skips lighting work while culled or hidden and catches up when shown again', async () => {
    const group = await view.deepToken('culled', depthLook({ over: null, background: WHITE, art: art('dot.png') }), discIn);
    const worked = vi.mocked(lightOn);
    shine(lamp(-260));
    worked.mockClear();
    group.renderable = false;
    shine(lamp(260));
    expect(worked).not.toHaveBeenCalled();
    group.renderable = true;
    group.visible = false;
    shine(lamp(300));
    expect(worked).not.toHaveBeenCalled();
    group.visible = true;
    const pixel = view.at(400, 400);
    expect(worked).toHaveBeenCalledTimes(1);
    expect(light(pixel(-32, 0))).toBeLessThan(light(pixel(32, 0)) - 60);
  });
});
