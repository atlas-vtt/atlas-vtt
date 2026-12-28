import { CanvasSource, Container, RenderTexture, Sprite, Texture, WebGLRenderer, type Renderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { BelowTokens } from '../../src/app/pixi/lighting/levels/BelowTokens';
import { DownedTokenOverlay } from '../../src/app/pixi/token-renderer/DownedTokenOverlay';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { ArtHold } from '../../src/app/pixi/token-renderer/art/artHold';
import { computeTokenPixelSize } from '../../src/app/pixi/token-renderer/tokenSizing';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import type { TokenEntity } from '../../src/app/types';

/**
 * Tokens without a look of their own are drawn as before looks came: the map's tokens (`SpriteFactory`, with the
 * downed look over them), the levels below (`BelowTokens`), and what a frame of 100 tokens costs in draw calls.
 * `VITE_TOKEN_LOOK_REFERENCE=write` writes the pictures and the count to `out/token-look-reference/`; every later
 * run compares with them, pixel for pixel.
 */

const CELL = 70;
const SIDE = 384;
const REFERENCE = 'out/token-look-reference';
const write = (import.meta.env as Record<string, string | undefined>).VITE_TOKEN_LOOK_REFERENCE === 'write';
const renderer = new WebGLRenderer();
const grid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;
const target = RenderTexture.create({ width: SIDE, height: SIDE });

/** Art that shows its turn and its proportions: a gradient with a point at the top and a mark at the right. */
function art(width: number, height: number, colour: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#f8f2d0');
  gradient.addColorStop(0.5, colour);
  gradient.addColorStop(1, '#101018');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.moveTo(width / 2, 4);
  context.lineTo(width / 2 + 14, 34);
  context.lineTo(width / 2 - 14, 34);
  context.fill();
  context.fillStyle = '#ff2020';
  context.fillRect(width - 20, height / 2 - 6, 16, 12);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
}

const SQUARE = art(128, 128, '#3a7bd5');
const TALL = art(96, 160, '#2fbf71');

const hold = (texture: Texture): ArtHold => ({ texture: Promise.resolve(texture), seen: true, setSeen: () => undefined, onReplaced: () => undefined, release: () => undefined });

interface Case {
  name: string;
  token: Partial<TokenEntity>;
  texture: Texture;
  downed?: boolean;
}

const SIZES = [0.75, 1, 1.5, 2];
const CASES: Case[] = SIZES.flatMap((size): Case[] => [
  { name: `ring-${size}`, token: { size }, texture: SQUARE },
  { name: `coloured-${size}`, token: { size, ringColor: '#dc2626' }, texture: SQUARE },
  { name: `no-ring-${size}`, token: { size, showRing: false }, texture: TALL },
  { name: `turned-${size}`, token: { size, rotation: 37, ringColor: '#2563eb' }, texture: SQUARE },
  { name: `turned-no-ring-${size}`, token: { size, rotation: 115, showRing: false }, texture: TALL },
  { name: `downed-${size}`, token: { size, ringColor: '#9333ea' }, texture: SQUARE, downed: true },
  { name: `downed-no-ring-${size}`, token: { size, showRing: false }, texture: TALL, downed: true },
]);

function entity(id: string, token: Partial<TokenEntity>): TokenEntity {
  return { kind: 'token', id, imagePath: `art/${id}.png`, x: SIDE / 2, y: SIDE / 2, size: 1, ...token } as TokenEntity;
}

/** What `stage` looks like over an opaque ground, as RGBA bytes. */
function pixelsOf(stage: Container): Uint8Array | Uint8ClampedArray {
  const scene = new Container();
  const ground = new Sprite(Texture.WHITE);
  ground.setSize(SIDE, SIDE);
  ground.tint = 0x33473a;
  scene.addChild(ground, stage);
  renderer.render({ container: scene, target, clear: true });
  const { pixels } = renderer.extract.pixels({ target });
  scene.removeChildren();
  ground.destroy();
  return pixels;
}

async function pngOf(pixels: Uint8Array | Uint8ClampedArray): Promise<string> {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), SIDE, SIDE), 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function pixelsOfPng(base64: string): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'image/png' }));
  const context = new OffscreenCanvas(SIDE, SIDE).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, SIDE, SIDE).data;
}

/** Writes the picture in write mode, else the number of bytes in which it differs from the one written by more than `tolerance`. */
async function against(name: string, pixels: Uint8Array | Uint8ClampedArray, tolerance = 0): Promise<number> {
  const path = `${REFERENCE}/${name}.png`;
  if (write) {
    await commands.writeFile(path, await pngOf(pixels), 'base64');
    return 0;
  }
  await commands.writeFile(`out/token-look-now/${name}.png`, await pngOf(pixels), 'base64');
  const reference = await pixelsOfPng(await commands.readFile(path, 'base64'));
  let differ = 0;
  for (let i = 0; i < reference.length; i++) if (Math.abs(reference[i]! - pixels[i]!) > tolerance) differ++;
  return differ;
}

/** A token as the map draws it once its ring has loaded: made, sized and ringed as `TokenRenderer` does, turned. */
async function mapToken(factory: SpriteFactory, token: TokenEntity, texture: Texture): Promise<Container> {
  const group = await factory.createTokenSprite(token, texture, hold(texture));
  factory.updateTokenSize(token.id, group, token.size || 1);
  factory.createTokenRing(group, token.ringColor || '#ffffff', computeTokenPixelSize(CELL, token.size || 1));
  if (token.rotation) factory.updateTokenRotation(group, token.rotation);
  return group;
}

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, backgroundAlpha: 1, antialias: false });
});

afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

describe('tokens without a look of their own', () => {
  it('are drawn on the map as before, ringed, coloured, unframed, turned and downed, at every size', async () => {
    const factory = new SpriteFactory(grid);
    await factory.preloadTokenRingTexture();
    const downed = new DownedTokenOverlay(() => undefined, () => null);
    const changed: string[] = [];
    for (const { name, token, texture, downed: isDowned } of CASES) {
      const group = await mapToken(factory, entity(name, token), texture);
      if (isDowned) downed.update(group as Parameters<DownedTokenOverlay['update']>[0], true, false);
      const differ = await against(`map-${name}`, pixelsOf(group));
      if (differ > 0) changed.push(`${name}: ${differ}`);
      downed.release(group as Parameters<DownedTokenOverlay['release']>[0]);
      factory.destroyTokenSprite(group);
    }
    downed.destroy();
    expect(changed).toEqual([]);
  });

  // Their art was cut by a stencil mask there, and is a mesh of the same circle now, as on the map: the art is sampled
  // across the mesh's triangles, which moves a few pixels inside it by up to eight steps where the art has a sharp edge.
  it('are drawn on the levels below as before', async () => {
    await new SpriteFactory(grid).preloadTokenRingTexture();
    let arrived = 0;
    const below = new BelowTokens({ hold: (path) => hold(path.includes('no-ring') ? TALL : SQUARE) }, () => { arrived++; });
    const changed: string[] = [];
    for (const { name, token } of CASES.filter((each) => !each.downed)) {
      const before = arrived;
      below.sync({ [name]: entity(name, token) }, CELL, 1);
      await expect.poll(() => arrived).toBeGreaterThan(before);
      const differ = await against(`below-${name}`, pixelsOf(below.view), 8);
      if (differ > 0) changed.push(`${name}: ${differ}`);
    }
    below.destroy();
    expect(changed).toEqual([]);
  });

  it('cost no more draw calls in a frame of 100 tokens', async () => {
    const factory = new SpriteFactory(grid);
    await factory.preloadTokenRingTexture();
    const arts = Array.from({ length: 60 }, (_, i) => art(128, 128, `hsl(${i * 6} 60% 50%)`));
    const stage = new Container({ sortableChildren: true });
    for (let i = 0; i < 100; i++) {
      const token = entity(`t${i}`, { size: 1 + (i % 3) * 0.5, x: (i % 10) * 38 + 10, y: Math.floor(i / 10) * 38 + 10, ringColor: i % 4 === 0 ? undefined : ['#dc2626', '#2563eb', '#9333ea'][i % 3], showRing: i % 7 !== 0, rotation: (i * 23) % 360 });
      const group = await mapToken(factory, token, arts[i % arts.length]!);
      group.position.set(token.x, token.y);
      stage.addChild(group);
    }
    const gl = (renderer as Renderer & { gl: WebGL2RenderingContext }).gl;
    renderer.render({ container: stage, target, clear: true });
    let draws = 0;
    const drawElements = gl.drawElements.bind(gl);
    const drawArrays = gl.drawArrays.bind(gl);
    gl.drawElements = (...args) => { draws++; drawElements(...args); };
    gl.drawArrays = (...args) => { draws++; drawArrays(...args); };
    try {
      renderer.render({ container: stage, target, clear: true });
    } finally {
      gl.drawElements = drawElements;
      gl.drawArrays = drawArrays;
    }
    const path = `${REFERENCE}/draws.txt`;
    if (write) await commands.writeFile(path, `${draws}\n`);
    else expect(draws, `${draws} draw calls`).toBeLessThanOrEqual(Number.parseInt(await commands.readFile(path), 10));
    expect(draws).toBeGreaterThan(0);
  });
});
