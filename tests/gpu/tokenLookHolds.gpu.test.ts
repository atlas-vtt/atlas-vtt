import { CanvasSource, Container, RenderTexture, Sprite, Texture, WebGLRenderer } from 'pixi.js';
import type { App } from 'obsidian';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tokenOverlays } from '../../src/app/api/extensionPoints';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { FreehandGridPreview } from '../../src/app/pixi/FreehandGridPreview';
import { BelowTokens } from '../../src/app/pixi/lighting/levels/BelowTokens';
import { composedPictureCount } from '../../src/app/pixi/token-renderer/look/composedPictures';
import { heldPictureCount } from '../../src/app/pixi/token-renderer/look/lookPictures';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { TextureCache } from '../../src/app/pixi/token-renderer/TextureCache';
import { fitTokenArtwork } from '../../src/app/pixi/token-renderer/tokenArtwork';
import { OVERLAYS_LABEL, TokenOverlays } from '../../src/app/pixi/token-renderer/TokenOverlays';
import { getTokenRingOuterDiameter } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import { loadedTokenRingTexture, loadTokenRingTexture } from '../../src/app/pixi/token-renderer/tokenRingTexture';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { installTestLooks, ownRing, picture, PLAIN_LOOK, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { destroyTree } from '../../src/app/pixi/utils/destroyTree';

/**
 * Who holds a picture, and for how long: whatever draws a picture holds it while it draws it, so no one else's letting go
 * destroys it, and a wait for a picture belongs to the hold that waits.
 */

const CELL = 70;
const SIDE = 400;
const renderer = new WebGLRenderer();
const target = RenderTexture.create({ width: SIDE, height: SIDE });
const grid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;
const factory = new SpriteFactory(grid);
let looks: TestLooks | undefined;
const groups: TokenGroupContainer[] = [];
/** What a test leaves to undo, also where it failed. */
const undo: (() => void)[] = [];
const footprintRing = getTokenRingOuterDiameter(62, 4);

type Rgb = readonly [number, number, number];
const isRed = ([r, g, b]: Rgb): boolean => r > g + 80 && r > b + 80;
const isBlue = ([r, g, b]: Rgb): boolean => b > r + 80 && b > g + 60;

function art(colour: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.fillStyle = colour;
  context.fillRect(0, 0, 64, 64);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

async function token(id: string, texture = art('#2040ff')): Promise<TokenGroupContainer> {
  const group = await factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size: 1 } as TokenEntity, texture, undefined as never);
  group.position.set(SIDE / 2);
  groups.push(group);
  return group;
}

function free(group: TokenGroupContainer): void {
  groups.splice(groups.indexOf(group), 1);
  factory.destroyTokenSprite(group);
}

function at(view: Container): (x: number, y: number) => Rgb {
  renderer.render({ container: view, target, clear: true, clearColor: [0, 0, 0, 1] });
  const { pixels } = renderer.extract.pixels({ target });
  return (x, y) => {
    const o = (Math.round(SIDE / 2 + y) * SIDE + Math.round(SIDE / 2 + x)) * 4;
    return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
  };
}

const look = (changes: Partial<ShownLook>): ShownLook => ({ ...PLAIN_LOOK, ...changes });
const drawnWhen = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000, interval: 20 });
/** Lets an unload that was started finish: PIXI destroys a texture it unloads after an await. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 100));
const ringOf = (group: Container): Sprite => group.getChildByLabel('tokenRing', true) as Sprite;

/** A png of one colour, as a vault file holds it. */
async function png(colour: string): Promise<ArrayBuffer> {
  const response = await fetch(picture(64, 64, (context) => {
    context.fillStyle = colour;
    context.fillRect(0, 0, 64, 64);
  }));
  return response.arrayBuffer();
}

/** The view's token art over an in-memory vault. */
const artCache = (app: App): TextureCache => new TextureCache(app, { idleArtOnGpu: true, videos: { tokenVideoBytes: 0, tokenVideosPlaying: 0 } });

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  await factory.preloadTokenRingTexture();
});

afterEach(async () => {
  for (const step of undo.splice(0).reverse()) step();
  for (const group of [...groups]) free(group);
  tokenOverlays.clear();
  looks?.restore();
  looks = undefined;
  // The default ring held again, as the view holds it.
  await loadTokenRingTexture();
});

afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

describe('a look waiting for its pictures', () => {
  it('shows a ring switched off and on again while its picture first loads, once that has loaded', async () => {
    const wide = look({ ring: ownRing('wide.png', { span: 2 }) });
    looks = installTestLooks({ t: wide });
    looks.files.set('wide.png', wingedRingPicture('#e0b000', 0.45));
    const group = await token('t');
    looks.set('t', look({ ring: null }));
    fitTokenArtwork(group);
    looks.set('t', wide);
    fitTokenArtwork(group);
    await drawnWhen(() => expect(ringOf(group).width).toBeCloseTo(2 * footprintRing, 0));
  });
});

describe('art below', () => {
  const placed = { kind: 'token', id: 't', imagePath: 'a.png', x: SIDE / 2, y: SIDE / 2, size: 1 } as TokenEntity;

  async function scene(): Promise<{ app: App; cache: TextureCache; below: BelowTokens }> {
    looks = installTestLooks();
    const { app } = createInMemoryApp();
    await app.vault.createBinary('a.png', await png('#ff2020'));
    await app.vault.createBinary('b.png', await png('#2040ff'));
    const cache = artCache(app);
    const below = new BelowTokens(cache, () => undefined);
    undo.push(() => cache.destroyAll(), () => below.destroy());
    below.sync({ t: placed }, CELL, 1);
    await drawnWhen(() => expect(isRed(at(below.view)(0, 0))).toBe(true));
    return { app, cache, below };
  }

  it('keeps drawing a token\'s art until its new art is there, whatever is evicted meanwhile', async () => {
    const { cache, below } = await scene();
    below.sync({ t: { ...placed, imagePath: 'b.png' } }, CELL, 1);
    cache.evictUnused([]);
    below.sync({ t: { ...placed, imagePath: 'b.png', x: SIDE / 2 + 2 } }, CELL, 1);
    expect(isRed(at(below.view)(2, 0))).toBe(true);
    await drawnWhen(() => expect(isBlue(at(below.view)(2, 0))).toBe(true));
  });

  it('draws a token\'s art anew when its file changes, never the art that change destroyed', async () => {
    const { app, cache, below } = await scene();
    await app.vault.modifyBinary(app.vault.getFileByPath('a.png')!, await png('#2040ff'));
    expect(await cache.reload('a.png', () => undefined)).toBe(true);
    expect(isBlue(at(below.view)(0, 0))).toBe(true);
  });
});

describe('a picture shared by others', () => {
  it('keeps a plugin\'s overlay when the last ring with the same picture goes, and lets go of it with its layer', async () => {
    const url = wingedRingPicture('#30c0c0', 0.5);
    looks = installTestLooks({ r: look({ ring: ownRing('same.png') }) });
    looks.files.set('same.png', url);
    const count = heldPictureCount();
    const ringed = await token('r');
    await drawnWhen(() => expect(ringOf(ringed).texture.source.width).toBe(256));
    const plain = await token('plain');
    const overlays = new TokenOverlays(() => overlays.update(plain));
    const remove = tokenOverlays.add({ image: url, span: 1 });
    overlays.update(plain);
    const layer = (): Container | null => plain.getChildByLabel(OVERLAYS_LABEL);
    await drawnWhen(() => expect(layer()?.children).toHaveLength(1));
    free(ringed);
    await settled();
    const sprite = layer()!.children[0] as Sprite;
    expect(sprite.texture.destroyed).toBe(false);
    expect(sprite.texture.source?.destroyed).toBe(false);
    remove();
    overlays.update(plain);
    expect(layer()).toBeNull();
    expect(heldPictureCount()).toBe(count);
  });

  it('keeps the ring of the grid preview when the default ring changes under it, and lets go of it with the preview', async () => {
    looks = installTestLooks();
    const count = heldPictureCount();
    const preview = new FreehandGridPreview('square');
    const ring = (): Sprite | undefined => (preview.view.children[1] as Container).children.find((child): child is Sprite => child instanceof Sprite);
    await drawnWhen(() => expect(ring()).toBeTruthy());
    looks.restore();
    looks = installTestLooks({}, ownRing('other.png'));
    looks.files.set('other.png', wingedRingPicture('#40a040', 0.6));
    // What the view does when the default ring changes.
    loadedTokenRingTexture();
    await settled();
    expect(ring()!.texture.destroyed).toBe(false);
    expect(ring()!.texture.source?.destroyed).toBe(false);
    preview.destroy();
    looks.restore();
    looks = undefined;
    loadedTokenRingTexture();
    await settled();
    expect(heldPictureCount()).toBe(count);
  });

  it('shares a picture between token art by address and a ring, neither destroying what the other draws', async () => {
    const small = wingedRingPicture('#c03080', 0.5);
    const large = wingedRingPicture('#8030c0', 0.5, 2048);
    looks = installTestLooks({ s: look({ ring: ownRing('small.png') }), l: look({ ring: ownRing('large.png') }) });
    looks.files.set('small.png', small);
    looks.files.set('large.png', large);
    const ringed = [await token('s'), await token('l')];
    await drawnWhen(() => expect(ringed.map((group) => ringOf(group).texture.source.width)).toEqual([256, 2048]));
    const cache = artCache(createInMemoryApp().app);
    // Art that fits is the loaded picture itself; art too large is scaled, its load let go of at once.
    for (const url of [small, large]) {
      const hold = cache.hold(url);
      await hold.texture;
      hold.release();
    }
    cache.evictUnused([]);
    await settled();
    for (const group of ringed) expect(ringOf(group).texture.source?.destroyed).toBe(false);

    const again = cache.hold(small);
    const shown = await again.texture;
    for (const group of [...ringed]) free(group);
    await settled();
    expect(shown.source?.destroyed).toBe(false);
    again.release();
    cache.destroyAll();
  });
});

describe('a view going', () => {
  it('lets go of a look\'s pictures when its token\'s group is destroyed, whoever destroys it', async () => {
    looks = installTestLooks({ g: look({ ring: ownRing('gone.png', { span: 1.5 }) }) });
    looks.files.set('gone.png', wingedRingPicture('#906030', 0.5));
    const count = heldPictureCount();
    const group = await token('g');
    await drawnWhen(() => expect(ringOf(group).texture.source.width).toBe(256));
    groups.splice(groups.indexOf(group), 1);
    destroyTree(group);
    expect(heldPictureCount()).toBe(count);
  });

  it('lets go of every picture when a view and its renderer go while its pictures still load', async () => {
    const pictures = heldPictureCount();
    const composed = composedPictureCount();
    const player = new WebGLRenderer();
    await player.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
    const playerFactory = new SpriteFactory(grid, true);
    looks = installTestLooks({ p: look({ ring: ownRing('late.png', { span: 1.5, shape: { kind: 'vault', path: 'late-shape.png' } }), background: { kind: 'gradient', colours: ['#000000', '#ffffff'] } }) });
    looks.files.set('late.png', wingedRingPicture('#a0a0a0', 0.6, 512));
    looks.files.set('late-shape.png', wingedRingPicture('#ffffff', 0.4, 512));
    const group = await playerFactory.createTokenSprite({ kind: 'token', id: 'p', imagePath: 'p.png', x: 0, y: 0, size: 1 } as TokenEntity, art('#2040ff'), undefined as never);
    player.render({ container: group });
    playerFactory.destroyTokenSprite(group);
    player.destroy();
    await settled();
    expect(heldPictureCount()).toBe(pictures);
    expect(composedPictureCount()).toBe(composed);
  });
});
