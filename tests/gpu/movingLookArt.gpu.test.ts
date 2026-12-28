import { CanvasSource, Container, Mesh, RenderTexture, Texture, WebGLRenderer } from 'pixi.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { composedPictureCount, holdComposed } from '../../src/app/pixi/token-renderer/look/composedPictures';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { getTokenRingOuterDiameter } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { installTestLooks, ownRing, picture, PLAIN_LOOK, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';

/**
 * Art that moves (a video, an animated image: a source that shows new frames) in a ring with a shape, under a painted
 * mask, over the top and in a disc: every part of it shows the new frame, none stays on an old one.
 */

const CELL = 70;
const SIDE = 400;
const renderer = new WebGLRenderer();
const target = RenderTexture.create({ width: SIDE, height: SIDE });
const grid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;
const factory = new SpriteFactory(grid);
let looks: TestLooks | undefined;
const groups: TokenGroupContainer[] = [];

type Rgb = readonly [number, number, number];
const RED: Rgb = [255, 32, 32];
const BLUE: Rgb = [32, 64, 255];
const YELLOW: Rgb = [255, 220, 0];
const near = (colour: Rgb, wanted: Rgb, by = 24): boolean => colour.every((value, i) => Math.abs(value - wanted[i]!) <= by);
/** The art's colour by its hue, under the glass's light or shade as well. */
const shows = (colour: Rgb, wanted: Rgb): boolean => (wanted === RED ? colour[0] > colour[1] + 80 && colour[0] > colour[2] + 80 : colour[2] > colour[0] + 80 && colour[2] > colour[1] + 60);
const hex = ([r, g, b]: Rgb): string => `rgb(${r}, ${g}, ${b})`;
const footprintRing = getTokenRingOuterDiameter(62, 4);

/** Art whose frames are painted by hand: `show` paints the next one and tells its source, as a video's frame does. */
function movingArt(colour: Rgb, side = 64): { texture: Texture; show: (next: Rgb) => void } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d')!;
  const source = new CanvasSource({ resource: canvas });
  const show = (next: Rgb): void => {
    context.fillStyle = hex(next);
    context.fillRect(0, 0, side, side);
    source.update();
  };
  context.fillStyle = hex(colour);
  context.fillRect(0, 0, side, side);
  return { texture: new Texture({ source }), show };
}

async function token(id: string, texture: Texture): Promise<TokenGroupContainer> {
  const group = await factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size: 1 } as TokenEntity, texture);
  group.position.set(SIDE / 2);
  groups.push(group);
  return group;
}

function at(group: Container): (x: number, y: number) => Rgb {
  renderer.render({ container: group, target, clear: true, clearColor: [0, 0, 0, 1] });
  const { pixels } = renderer.extract.pixels({ target });
  return (x, y) => {
    const o = (Math.round(SIDE / 2 + y) * SIDE + Math.round(SIDE / 2 + x)) * 4;
    return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
  };
}

const look = (changes: Partial<ShownLook>): ShownLook => ({ ...PLAIN_LOOK, ...changes });
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000, interval: 20 });

/** A narrow upright shield as the opening: the art shows within it only. */
const shield = (): string => picture(128, 128, (context) => {
  context.fillStyle = '#ffffff';
  context.fillRect(48, 16, 32, 96);
});
/** A mask that keeps the top fifth of the picture. */
const topFifth = (): string => picture(64, 64, (context) => {
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 64, 12);
});

const SHIELDED = (): ShownLook => look({ ring: ownRing('frame.png', { span: 1.5, shape: { kind: 'vault', path: 'shield.png' } }), over: { kind: 'arc', arc: { at: 0, width: 180 } } });
const MASKED = (): ShownLook => look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'mask', mask: { kind: 'vault', path: 'mask.png' } } });

function install(tokens: Record<string, ShownLook>): void {
  looks = installTestLooks(tokens);
  looks.files.set('frame.png', wingedRingPicture('#ffdc00', 0.6, 128));
  looks.files.set('shield.png', shield());
  looks.files.set('band.png', wingedRingPicture('#ffdc00', 0.3));
  looks.files.set('mask.png', topFifth());
}

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  await factory.preloadTokenRingTexture();
});

afterEach(() => {
  for (const group of groups.splice(0)) factory.destroyTokenSprite(group);
  looks?.restore();
  looks = undefined;
});

afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

describe('art that moves', () => {
  it('keeps moving inside a ring\'s shape and over the top, all of it on the same frame', async () => {
    install({ a: SHIELDED() });
    const art = movingArt(RED);
    const group = await token('a', art.texture);
    // Still, it is composed with the shape once, as any art
    await wait(() => expect(composedPictureCount()).toBe(1));
    expect(shows(at(group)(0, 20), RED)).toBe(true);

    art.show(BLUE);
    await wait(() => expect(shows(at(group)(0, 20), BLUE)).toBe(true));
    const pixel = at(group);
    // The art rising over the ring shows the same frame, and nothing of it beside the shield within the old circle
    expect(shows(pixel(0, -20), BLUE)).toBe(true);
    expect(shows(pixel(-28, 10), BLUE)).toBe(false);
    // Cut as it is drawn, it gives back the composed picture
    expect(composedPictureCount()).toBe(0);
    expect((group.getChildByLabel('tokenArt', true) as Mesh).shader).not.toBeNull();

    art.show(RED);
    expect(shows(at(group)(0, 20), RED)).toBe(true);
    expect(shows(at(group)(0, -20), RED)).toBe(true);
  });

  it('lets go of what each cut was drawn with as it is drawn anew, and of all of it with its token', async () => {
    install({ a: SHIELDED() });
    const art = movingArt(RED);
    const listening = (): number => art.texture.source.listenerCount('change');
    const before = listening();
    const group = await token('a', art.texture);
    await wait(() => expect(composedPictureCount()).toBe(1));
    art.show(BLUE);
    const cut = (): Mesh => group.getChildByLabel('tokenArt', true) as Mesh;
    await wait(() => expect(cut().shader).toBeTruthy());
    const warnings = vi.spyOn(console, 'warn');
    const drawnWith = [];
    for (let size = 0; size < 100; size++) {
      drawnWith.push({ geometry: cut().geometry, shader: cut().shader! });
      factory.updateTokenSize('a', group, 1 + (size % 2));
      at(group);
    }
    groups.splice(groups.indexOf(group), 1);
    factory.destroyTokenSprite(group);
    expect(listening()).toBe(before);
    expect(drawnWith.every(({ geometry, shader }) => geometry.attributes === null && shader.glProgram === null)).toBe(true);
    expect(warnings.mock.calls.flat().join(' ')).not.toContain('destroyed while still bound');
    warnings.mockRestore();
  });

  it('keeps moving under a painted mask and in its disc', async () => {
    install({ m: MASKED() });
    const art = movingArt(RED);
    const group = await token('m', art.texture);
    const side = 1.6 * footprintRing;
    // Inside the top of the art's box, where the band lies over the disc and the mask raises the art over the band
    const top = -(1.6 * footprintRing * 0.3 * 1.04) / 2 + 2;
    // Once the band's picture is there
    await wait(() => expect(near(at(group)(0, side / 2 - 6), YELLOW)).toBe(true));
    expect(shows(at(group)(0, top), RED)).toBe(true);

    art.show(BLUE);
    await wait(() => expect(shows(at(group)(0, top), BLUE)).toBe(true));
    // The disc and what the mask raises over the band show the same frame
    expect(shows(at(group)(0, 0), BLUE)).toBe(true);
    expect(near(at(group)(0, side / 2 - 6), YELLOW)).toBe(true);
  });

  it('keeps moving in a disc, over the top, as it always did', async () => {
    install({ d: look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'arc', arc: { at: 0, width: 180 } } }) });
    const art = movingArt(RED);
    const group = await token('d', art.texture);
    await wait(() => expect(shows(at(group)(0, 0), RED)).toBe(true));
    art.show(BLUE);
    const corner = (1.6 * footprintRing * 0.3 * 1.04) / 2 - 3;
    expect(shows(at(group)(0, 0), BLUE)).toBe(true);
    expect(shows(at(group)(corner, -corner), BLUE)).toBe(true);
    expect(composedPictureCount()).toBe(0);
  });
});

const TOKENS = 16;
const FRAMES = 40;
const ART_SIDE = 512;

/** Milliseconds per frame, the median of `FRAMES`, each frame showing new art on every token and drawing all of them. */
async function measure(stage: Container, frame: (index: number) => void): Promise<number> {
  const times: number[] = [];
  for (let index = 0; index < FRAMES; index++) {
    const start = performance.now();
    frame(index);
    renderer.render({ container: stage, target, clear: true });
    // Waits for the GPU, so the time is the frame's, not its queueing.
    renderer.extract.pixels({ target, frame: { x: 0, y: 0, width: 1, height: 1 } as never });
    times.push(performance.now() - start);
  }
  return [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]!;
}

describe('16 tokens of moving art', () => {
  it('cost about as much per frame cut as they are drawn as in their discs, and less than composed anew each frame', async () => {
    const shapes = Object.fromEntries(Array.from({ length: TOKENS }, (_, i) => [`s${i}`, i % 2 ? SHIELDED() : MASKED()]));
    const discs = Object.fromEntries(Array.from({ length: TOKENS }, (_, i) => [`d${i}`, look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'arc', arc: { at: 0, width: 180 } } })]));
    install({ ...shapes, ...discs });
    // At the size token videos play at on a large token
    const arts = Array.from({ length: TOKENS }, () => movingArt(RED, ART_SIDE));
    const cutter = movingArt(RED, ART_SIDE).texture;
    const colours: Rgb[] = [RED, BLUE];
    const stageOf = async (prefix: string): Promise<Container> => {
      const stage = new Container();
      for (let i = 0; i < TOKENS; i++) {
        const group = await token(`${prefix}${i}`, arts[i]!.texture);
        group.position.set(40 + (i % 4) * 100, 40 + Math.floor(i / 4) * 100);
        stage.addChild(group);
      }
      return stage;
    };
    const shown = (index: number): void => { for (const art of arts) art.show(colours[index % 2]!); };

    const disc = await stageOf('d');
    const cut = await stageOf('s');
    // Every token has seen its art move and is cut as it is drawn
    shown(1);
    await wait(() => expect(composedPictureCount()).toBe(0));
    const discMs = await measure(disc, shown);
    const cutMs = await measure(cut, shown);
    // The other way: a picture composed again from each new frame, for every token
    const composed = await measure(new Container(), (index) => {
      shown(index);
      for (let i = 0; i < TOKENS; i++) {
        const box = { x: -60, y: -60, width: 120, height: 120 };
        const held = holdComposed({ key: `frame-${index}-${i}`, frame: box, picture: { texture: arts[i]!.texture, box }, cutter: { texture: cutter, box } });
        renderer.texture.initSource(held.texture.source);
        held.release();
      }
    });
    const result = { tokens: TOKENS, frames: FRAMES, discMs, cutMs, composedAnewMs: composed };
    await commands.writeFile(`${import.meta.env.VITE_MOVING_OUT ?? 'out'}/moving-look-art.json`, JSON.stringify(result, null, 2));
    // SwiftShader in a headless browser: the proportions say more than the times.
    expect(cutMs).toBeLessThan(composed);
    expect(cutMs).toBeLessThan(discMs * 2);
  });
});
