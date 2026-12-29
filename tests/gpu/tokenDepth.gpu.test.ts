import { CanvasSource, ColorMatrixFilter, Container, RenderTexture, Texture, WebGLRenderer } from 'pixi.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { composedPictureCount } from '../../src/app/pixi/token-renderer/look/composedPictures';
import { DEPTH_PART_LABEL } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { LOOK_BEHIND_LABEL } from '../../src/app/pixi/token-renderer/look/lookParts';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { installTestLooks, ownRing, PLAIN_LOOK, picture, type TestLooks } from '../helpers/lookFixtures';

/** A token drawn with depth, through `SpriteFactory` in a view that pans as Atlas's does, read as pixels. */

const CELL = 200;
const SIDE = 800;
const renderer = new WebGLRenderer();
const target = RenderTexture.create({ width: SIDE, height: SIDE });
const factory = new SpriteFactory({ getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem);
/** The view: a render group that pans, as the viewport, around the tokens' own render group. */
const stage = new Container();
const viewport = new Container();
const tokens = new Container({ isRenderGroup: true });
stage.addChild(viewport);
viewport.addChild(tokens);
let looks: TestLooks;
const groups: TokenGroupContainer[] = [];

type Rgb = readonly [number, number, number];

/** A green bar across the art's middle, from edge to edge, clear above and below. */
function bar(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#00ff00';
  context.fillRect(0, 104, 256, 48);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
}

const barFile = (): string => picture(256, 256, (context) => {
  context.fillStyle = '#00ff00';
  context.fillRect(0, 104, 256, 48);
});

const look = (changes: Partial<ShownLook> = {}): ShownLook => ({
  ...PLAIN_LOOK,
  ring: ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.7 } }),
  background: { kind: 'colour', colour: '#0000ff' },
  art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 1.2, x: 0, y: 0 },
  over: { kind: 'arc', arc: { at: 90, width: 90 } },
  depth: true,
  ...changes,
});

/** A round red ring, so its outer edge can be found. */
const redRing = (): string => picture(256, 256, (context) => {
  context.strokeStyle = '#ff0000';
  context.lineWidth = 38;
  context.beginPath();
  context.arc(128, 128, 109, 0, Math.PI * 2);
  context.stroke();
});

async function token(id: string, shown: ShownLook, size = 1): Promise<TokenGroupContainer> {
  looks.set(id, shown);
  const group = await factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size } as TokenEntity, bar());
  tokens.addChild(group);
  groups.push(group);
  // Until its own ring has loaded it wears the default one.
  await vi.waitFor(() => {
    expect(depthOf(group) !== null).toBe(shown.depth);
    if (shown.ring) expect(isRed(shownAt(400, 400)(0, -0.46 * group.tokenSize))).toBe(true);
  }, { timeout: 5000, interval: 20 });
  return group;
}

const depthOf = (group: Container): Container | null => group.getChildByLabel(DEPTH_PART_LABEL, true);

/** The picture with the token's centre at (`x`, `y`) of it, and what lies `dx`, `dy` from that centre. */
function shownAt(x: number, y: number): (dx: number, dy: number) => Rgb {
  viewport.position.set(x, y);
  renderer.render({ container: stage, target, clear: true, clearColor: [1, 1, 1, 1] });
  const { pixels } = renderer.extract.pixels({ target });
  return (dx, dy) => {
    const o = (Math.round(y + dy) * SIDE + Math.round(x + dx)) * 4;
    return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
  };
}

const isGreen = ([r, g, b]: Rgb): boolean => g > 120 && g > r + 60 && g > b + 60;
const isRed = ([r, g, b]: Rgb): boolean => r > 120 && r > g + 60 && r > b + 60;
/** How far right of the centre the green bar still shows. */
const reach = (pixel: (dx: number, dy: number) => Rgb): number => {
  let far = 0;
  for (let dx = 0; dx < 190; dx++) if (isGreen(pixel(dx, 0))) far = dx;
  return far;
};
/** Where the ring's outer edge ends above the centre. */
const top = (pixel: (dx: number, dy: number) => Rgb): number => {
  for (let dy = -130; dy < 0; dy++) if (isRed(pixel(0, dy))) return dy;
  return 0;
};

/** How far the ring reaches into its opening past its inner edge, 40 px below the middle: from the left and from the right. */
const wall = (pixel: (dx: number, dy: number) => Rgb): { left: number; right: number } => {
  const isBlue = ([r, g, b]: Rgb): boolean => b > 90 && b > r + 40 && b > g + 40;
  const from = (side: 1 | -1): number => {
    for (let dx = 90; dx > 0; dx--) if (isBlue(pixel(side * dx, 40))) return 90 - dx;
    return 90;
  };
  return { left: from(-1), right: from(1) };
};

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  viewport.enableRenderGroup();
  await factory.preloadTokenRingTexture();
});

function start(): void {
  looks = installTestLooks();
  looks.files.set('ring.png', redRing());
  looks.files.set('bar.png', barFile());
}

afterEach(() => {
  for (const group of groups.splice(0)) factory.destroyTokenSprite(group);
  looks.restore();
});

afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

describe('a token drawn with depth', () => {
  it('lies in the middle of the view as the flat one does, art over the ring only in its slice', async () => {
    start();
    const flat = await token('flat', look({ depth: false }));
    const before = shownAt(400, 400);
    const [flatReach, flatTop] = [reach(before), top(before)];
    flat.visible = false;
    await token('deep', look());
    const middle = shownAt(400, 400);
    expect(Math.abs(reach(middle) - flatReach)).toBeLessThanOrEqual(2);
    expect(Math.abs(top(middle) - flatTop)).toBeLessThanOrEqual(1);
    // Left, outside the slice, the ring cuts the bar.
    expect(isRed(middle(-85, 0))).toBe(true);
    expect(isGreen(middle(85, 0))).toBe(true);
    expect(isGreen(middle(0, 0))).toBe(true);
  });

  it('brings its art out away from the middle of the view, the ring staying on the footprint', async () => {
    start();
    await token('deep', look());
    const middle = shownAt(400, 400);
    const right = shownAt(600, 400);
    const left = shownAt(200, 400);
    expect(reach(right)).toBeGreaterThan(reach(middle) + 5);
    expect(reach(left)).toBeLessThan(reach(middle) - 5);
    for (const pixel of [right, left]) expect(Math.abs(top(pixel) - top(middle))).toBeLessThanOrEqual(1);
  });

  it('takes the lean from the screen, whatever its own turn', async () => {
    start();
    const deep = await token('deep', look({ over: null }));
    factory.updateTokenRotation(deep, 180);
    const turned = wall(shownAt(600, 400));
    factory.updateTokenRotation(deep, 0);
    const unturned = wall(shownAt(600, 400));
    // Seen from its left, a token shows the wall of its ring on the right of its opening and none on the left.
    expect(unturned.right).toBeGreaterThan(unturned.left + 2);
    expect(Math.abs(turned.right - unturned.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(turned.left - unturned.left)).toBeLessThanOrEqual(1);
  });

  it('keeps its lean under a filter, as a downed token\'s grey', async () => {
    start();
    const deep = await token('deep', look());
    const without = reach(shownAt(600, 400));
    const layer = deep.getChildByLabel(LOOK_BEHIND_LABEL)!;
    layer.filters = [new ColorMatrixFilter()];
    expect(Math.abs(reach(shownAt(600, 400)) - without)).toBeLessThanOrEqual(1);
    layer.filters = null;
  });

  it('is seen from the middle of each picture drawn of it', async () => {
    start();
    await token('deep', look());
    const main = reach(shownAt(600, 400));
    // The player window's frame: the same world, wider, so the token lies in its middle.
    const wide = RenderTexture.create({ width: 1200, height: SIDE });
    renderer.render({ container: stage, target: wide, clear: true, clearColor: [1, 1, 1, 1] });
    const { pixels } = renderer.extract.pixels({ target: wide });
    let far = 0;
    for (let dx = 0; dx < 190; dx++) {
      const o = (400 * 1200 + 600 + dx) * 4;
      if (isGreen([pixels[o]!, pixels[o + 1]!, pixels[o + 2]!])) far = dx;
    }
    expect(far).toBeLessThan(main - 5);
    expect(reach(shownAt(600, 400))).toBe(main);
    wide.destroy(true);
  });

  it('looks from the middle on a sharp screen too', async () => {
    start();
    await token('deep', look());
    const main = reach(shownAt(600, 400));
    const sharp = RenderTexture.create({ width: SIDE, height: SIDE, resolution: 2 });
    renderer.render({ container: stage, target: sharp, clear: true, clearColor: [1, 1, 1, 1] });
    const { pixels, width } = renderer.extract.pixels({ target: sharp, resolution: 2 });
    let far = 0;
    for (let dx = 0; dx < 190; dx++) {
      const o = (800 * width + 2 * (600 + dx)) * 4;
      if (isGreen([pixels[o]!, pixels[o + 1]!, pixels[o + 2]!])) far = dx;
    }
    expect(width).toBe(2 * SIDE);
    expect(Math.abs(far - main)).toBeLessThanOrEqual(1);
    sharp.destroy(true);
  });

  it('stands over the map without a ring, and shows a hand-trimmed slice only where it was left', async () => {
    start();
    await token('bare', look({ ring: null, background: null }));
    expect(isGreen(shownAt(400, 400)(85, 0))).toBe(true);
    expect(isGreen(shownAt(400, 400)(-85, 0))).toBe(true);
    groups.splice(0).forEach((group) => factory.destroyTokenSprite(group));
    // A stroke over the bar's right end, in ten-thousandths of the art's side from its middle.
    await token('trimmed', look({ over: { kind: 'arc', arc: { at: 90, width: 90, erasures: [[1200, 4000, -200, 4000, 200]] } } }));
    const pixel = shownAt(400, 400);
    expect(isGreen(pixel(0, 0))).toBe(true);
    expect(isGreen(pixel(85, 0))).toBe(false);
    expect(pixel(85, 0)[0]).toBeGreaterThan(90);
  });

  it('lights a round body smoothly, without the grid its heights are kept on', async () => {
    start();
    looks.files.set('disc.png', picture(256, 256, (context) => {
      context.fillStyle = '#808080';
      context.beginPath();
      context.arc(128, 128, 100, 0, Math.PI * 2);
      context.fill();
    }));
    await token('round', look({ over: null, art: { picture: { kind: 'vault', path: 'disc.png' }, scale: 1.4, x: 0, y: 0 } }), 2);
    const pixel = shownAt(400, 400);
    const row = Array.from({ length: 201 }, (_, i) => pixel(i - 100, i - 100)[1]);
    // Away from the light a dome only darkens; the cells of its heights would show as steps up and down.
    expect(row[0]! - row.at(-1)!).toBeGreaterThan(6);
    expect(row).toEqual([...row].sort((a, b) => b - a));
  });

  it('lets go of all it held', async () => {
    start();
    const held = composedPictureCount();
    await token('held', look({ background: { kind: 'gradient', colours: ['#000000', '#ffffff'] } }));
    expect(composedPictureCount()).toBe(held + 1);
    factory.destroyTokenSprite(groups.pop()!);
    expect(composedPictureCount()).toBe(held);
  });
});
