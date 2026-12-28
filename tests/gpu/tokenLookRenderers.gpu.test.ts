import { CanvasSource, Container, RenderTexture, Texture, WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { watchGpuProcess } from './gpuProcessDeath';
import { installTestLooks, ownRing, picture, PLAIN_LOOK, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';

/** A look in more than one renderer, and in a renderer that loses its context: the same pixels in each, and after. */

const CELL = 70;
const SIDE = 400;
const grid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;
let looks: TestLooks | undefined;
const undo: (() => void)[] = [];

type Rgb = readonly [number, number, number];
const near = (colour: Rgb, wanted: Rgb, by = 24): boolean => colour.every((value, i) => Math.abs(value - wanted[i]!) <= by);
const BLUE: Rgb = [32, 64, 255];
const GREEN: Rgb = [0, 200, 0];
/** The grey band dyed in the token's yellow. */
const isYellow = ([r, g, b]: Rgb): boolean => r > 120 && g > 100 && b < 60;

function art(colour: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.fillStyle = colour;
  context.fillRect(0, 0, 64, 64);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

/** A renderer of its own and a factory drawing tokens into it, both undone after the test. */
async function view(playerView = false): Promise<{ renderer: WebGLRenderer; token: (id: string) => Promise<TokenGroupContainer>; at: (group: Container) => (x: number, y: number) => Rgb }> {
  const renderer = new WebGLRenderer();
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  const target = RenderTexture.create({ width: SIDE, height: SIDE });
  const factory = new SpriteFactory(grid, playerView);
  const groups: TokenGroupContainer[] = [];
  undo.push(() => {
    for (const group of groups) factory.destroyTokenSprite(group);
    target.destroy(true);
    if (renderer.gl) renderer.destroy();
  });
  return {
    renderer,
    token: async (id) => {
      const group = await factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size: 1 } as TokenEntity, art('#2040ff'), undefined as never);
      group.position.set(SIDE / 2);
      groups.push(group);
      return group;
    },
    at: (group) => {
      renderer.render({ container: group, target, clear: true, clearColor: [0, 0, 0, 1] });
      const { pixels } = renderer.extract.pixels({ target });
      return (x, y) => {
        const o = (Math.round(SIDE / 2 + y) * SIDE + Math.round(SIDE / 2 + x)) * 4;
        return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
      };
    },
  };
}

const look = (changes: Partial<ShownLook>): ShownLook => ({ ...PLAIN_LOOK, ...changes });
const drawnWhen = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000, interval: 20 });

/** A narrow upright shield as the opening: art and background show within it only. */
const shield = (): string => picture(128, 128, (context) => {
  context.fillStyle = '#ffffff';
  context.fillRect(48, 16, 32, 96);
});

/** A shaped ring with a background of one colour behind art that leaves its lower half open, in a recoloured band. */
function install(): void {
  const halfArt = picture(64, 64, (context) => {
    context.fillStyle = '#2040ff';
    context.fillRect(0, 0, 64, 32);
  });
  const shaped = look({
    ring: ownRing('frame.png', { span: 1.5, shape: { kind: 'vault', path: 'shield.png' }, recolours: true }),
    colour: '#ffdc00',
    background: { kind: 'colour', colour: '#00c800' },
    art: { picture: { kind: 'vault', path: 'half.png' }, scale: 1, x: 0, y: 0 },
  });
  looks = installTestLooks({ s: shaped });
  looks.files.set('frame.png', wingedRingPicture('#c0c0c0', 0.6, 128));
  looks.files.set('shield.png', shield());
  looks.files.set('half.png', halfArt);
}

/** Where the art, the background and the dyed band show on a token drawn by `install`. */
function expectShaped(pixel: (x: number, y: number) => Rgb): void {
  expect(near(pixel(0, -15), BLUE)).toBe(true);
  expect(near(pixel(0, 15), GREEN)).toBe(true);
  // Beside the shield, within the old circle, neither background nor art.
  expect(near(pixel(-28, 15), GREEN)).toBe(false);
  expect(isYellow(pixel(-48, 0))).toBe(true);
}

afterEach(() => {
  for (const step of undo.splice(0).reverse()) step();
  looks?.restore();
  looks = undefined;
});

describe('a background of one colour in a shaped ring', () => {
  it('fills the ring\'s shape behind the art', async () => {
    install();
    const { token, at } = await view();
    const errors = vi.spyOn(console, 'error');
    const group = await token('s');
    await drawnWhen(() => expectShaped(at(group)));
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('the player window beside the GM\'s', () => {
  it('draws the same look in both, and the GM\'s keeps it when the player window goes', async () => {
    install();
    const gm = await view();
    const player = await view(true);
    const mine = await gm.token('s');
    const theirs = await player.token('s');
    await drawnWhen(() => expectShaped(gm.at(mine)));
    await drawnWhen(() => expectShaped(player.at(theirs)));
    // The player window closes: its tokens go, then its renderer.
    undo.pop()!();
    expectShaped(gm.at(mine));
  });
});

describe('a lost graphics context', () => {
  it('draws the same look once the GPU process that held it died and the context is back', async () => {
    const gpu = watchGpuProcess();
    undo.push(() => gpu.stop());
    install();
    const { renderer, token, at } = await view();
    const group = await token('s');
    await drawnWhen(() => expectShaped(at(group)));
    await gpu.die(renderer.gl);
    expectShaped(at(group));
  });
});
