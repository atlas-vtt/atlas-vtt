import { RenderTexture, Texture, WebGLRenderer } from 'pixi.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { WholeArt } from '../../src/app/api/apiTypes';
import { createToken } from '../../src/app/api/apiTokens';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { lookPictures } from '../../src/app/tokenLooks/lookPictures';
import { resolveShownLook } from '../../src/app/tokenLooks/resolveLook';
import type { TokenEntity } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { installTestLooks, type TestLooks } from '../helpers/lookFixtures';

/** Tokens a plugin makes, converted by the real image workers and drawn as the map draws them, read as pixels. */

const SIDE = 640;
/** The map drawn so much larger that a hundredth of a token is most of a pixel. */
const ZOOM = 4;
const CELL = 70;
const renderer = new WebGLRenderer();
const target = RenderTexture.create({ width: SIDE, height: SIDE });
const factory = new SpriteFactory({ getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem);
const groups: TokenGroupContainer[] = [];
const urls: string[] = [];
let looks: TestLooks;

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  await factory.preloadTokenRingTexture();
});
afterEach(() => {
  for (const group of groups.splice(0)) factory.destroyTokenSprite(group);
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  looks.restore();
});
afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

/** The art: blue, 700 by 800, with red dots inside the square a token frames. */
const ART = { width: 700, height: 800 };
const FRAME = { left: 180, top: 270, side: 300 };
/** Dots by where they lie from the frame's middle, in frames. */
const INSIDE = [[-0.2, -0.12], [0.2, -0.12], [-0.16, 0.18], [0.16, 0.18]] as const;

function paint(): OffscreenCanvas {
  const canvas = new OffscreenCanvas(ART.width, ART.height);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#2040ff';
  context.fillRect(0, 0, ART.width, ART.height);
  context.fillStyle = '#ff2000';
  for (const [x, y] of INSIDE) {
    context.beginPath();
    context.arc(FRAME.left + (0.5 + x) * FRAME.side, FRAME.top + (0.5 + y) * FRAME.side, 14, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

const pngOf = async (canvas: OffscreenCanvas): Promise<ArrayBuffer> => (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();

async function pictures(): Promise<{ image: ArrayBuffer; whole: WholeArt }> {
  const art = paint();
  const square = new OffscreenCanvas(FRAME.side, FRAME.side);
  square.getContext('2d')!.drawImage(art, -FRAME.left, -FRAME.top);
  return {
    image: await pngOf(square),
    whole: { image: await pngOf(art), frame: { x: FRAME.left / ART.width, y: FRAME.top / ART.width, side: FRAME.side / ART.width } },
  };
}

type At = (x: number, y: number) => readonly [number, number, number];

/** The library token as the map draws it, by offsets from its middle in world pixels, once all its pictures are there. */
async function drawn(app: App, asset: TokenAsset, arrived: (at: At) => boolean): Promise<At> {
  const urlOf = async (path: string): Promise<string> => {
    const url = URL.createObjectURL(new Blob([await app.vault.readBinary(app.vault.getFileByPath(path)!)]));
    urls.push(url);
    return url;
  };
  for (const path of lookPictures(asset.look)) looks.files.set(path, await urlOf(path));
  // Flat: with depth the art bends toward the eye, which is no part of where it is laid.
  looks.set(asset.id, { ...resolveShownLook(asset, null, IRON_RING_ID, shownBuiltInRing), depth: false });
  const image = new Image();
  image.src = await urlOf(asset.imagePath);
  await image.decode();
  const group = await factory.createTokenSprite({ kind: 'token', id: asset.id, imagePath: asset.imagePath, x: 0, y: 0, size: 1 } as TokenEntity, Texture.from(image));
  groups.push(group);
  group.position.set(SIDE / 2);
  group.scale.set(ZOOM);
  const shoot = (): At => {
    renderer.render({ container: group, target, clear: true, clearColor: [0, 0, 0, 1] });
    const { pixels } = renderer.extract.pixels({ target });
    return (x, y) => {
      const o = (Math.round(SIDE / 2 + y * ZOOM) * SIDE + Math.round(SIDE / 2 + x * ZOOM)) * 4;
      return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
    };
  };
  let at = shoot();
  await vi.waitFor(() => { at = shoot(); expect(arrived(at)).toBe(true); }, { timeout: 5000, interval: 50 });
  return at;
}

const isBlue = ([r, , b]: readonly [number, number, number]): boolean => b > 120 && b > r + 80;
const isRed = ([r, , b]: readonly [number, number, number]): boolean => r > 120 && r > b + 80;

/** The middle of the red dot near (`x`, `y`), in world pixels. */
function dotNear(at: At, x: number, y: number): { x: number; y: number } {
  const sum = { x: 0, y: 0, n: 0 };
  for (let dy = -7; dy <= 7; dy += 1 / ZOOM) for (let dx = -7; dx <= 7; dx += 1 / ZOOM) if (isRed(at(x + dx, y + dy))) { sum.x += x + dx; sum.y += y + dy; sum.n++; }
  expect(sum.n).toBeGreaterThan(50);
  return { x: sum.x / sum.n, y: sum.y / sum.n };
}

describe('a token made through the API with its whole art', () => {
  it('shows the same art inside the ring as one made without, and none outside it until the GM opens an arc', async () => {
    looks = installTestLooks();
    Reflect.set(AssetService, 'instance', null);
    const { app } = createInMemoryApp();
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    const collectionId = (await assets.createCollection('Bestiary')).id;
    const { image, whole } = await pictures();
    const make = async (name: string, given?: WholeArt): Promise<TokenAsset> => {
      const { id } = await createToken(app, () => true, { collectionId, name, image, ...(given && { whole: given }) });
      return (await assets.getAssetById(id)) as TokenAsset;
    };
    const square = await make('Square');
    const closed = await make('Closed', whole);
    // Overflow, as Edit token stores it.
    const open: TokenAsset = { ...closed, id: 'open', look: { ...closed.look, over: { at: 90, width: 100 } } };
    expect(square.look?.art).toBeUndefined();
    expect(closed.look?.art).toBeDefined();
    expect(closed.look).not.toHaveProperty('over');

    const middle = (at: At): boolean => isBlue(at(0, 0));
    const [plain, inside, over] = [await drawn(app, square, middle), await drawn(app, closed, middle), await drawn(app, open, (at) => isBlue(at(45, 0)))];

    // The dots lie at the same places to a sixth of a map pixel, a four-hundredth of the token.
    const pictureSide = 62 / 0.8;
    for (const [x, y] of INSIDE) {
      const [wx, wy] = [x * pictureSide, y * pictureSide];
      const wanted = dotNear(plain, wx, wy);
      expect(Math.hypot(wanted.x - wx, wanted.y - wy)).toBeLessThan(0.3);
      for (const at of [inside, over]) {
        const found = dotNear(at, wx, wy);
        expect(Math.hypot(found.x - wanted.x, found.y - wanted.y), `${x}, ${y}`).toBeLessThan(0.17);
      }
    }

    // Round the ring, outside it: all black but within the arc, whose ends are soft over a few degrees.
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const [x, y] = [Math.sin((degrees * Math.PI) / 180) * 42, -Math.cos((degrees * Math.PI) / 180) * 42];
      expect(plain(x, y), `square, ${degrees}°`).toEqual([0, 0, 0]);
      expect(inside(x, y), `closed, ${degrees}°`).toEqual([0, 0, 0]);
      const off = Math.abs(degrees - 90);
      if (off <= 45) expect(isBlue(over(x, y)), `open, ${degrees}°`).toBe(true);
      else if (off >= 55) expect(over(x, y), `open, ${degrees}°`).toEqual([0, 0, 0]);
    }
  });
});
