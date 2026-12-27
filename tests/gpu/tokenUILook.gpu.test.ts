import '../setup/obsidianDom';
import { Application, Container } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import { TokenUIRenderer, type TokenUIStore } from '../../src/app/pixi/TokenUIRenderer';
import { MapButton } from '../../src/app/pixi/MapButton';
import { canvasThemeChanged } from '../../src/app/pixi/utils/canvasBadgeColors';
import type { BaseToken, Character } from '../../src/app/types';
import { HP } from '../mocks/resourceFixtures';

const SIZE = 400;
/** Screen pixels per UI unit: a medium token on a 70 px grid has one map pixel per unit. */
const ZOOM = 4;
const MIDDLE = SIZE / 2;
/** What a picture taken of the stage has where nothing is drawn. */
const NOTHING = [0, 0, 0] as const;
type Pixel = readonly [number, number, number];

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  document.body.className = '';
  document.body.removeAttribute('style');
});

async function stage(): Promise<{ world: Container; at: (x: number, y: number) => Pixel }> {
  const app = new Application();
  await app.init({ width: SIZE, height: SIZE, preference: 'webgl', antialias: true, autoStart: false, backgroundColor: 0xb3bf71 });
  cleanup.push(() => app.destroy(true, { children: true }));
  const world = new Container();
  world.position.set(MIDDLE);
  world.scale.set(ZOOM);
  app.stage.addChild(world);
  /** The pixel at a point of the world, in UI units from its middle. */
  const at = (x: number, y: number): Pixel => {
    app.render();
    const { pixels, width } = app.renderer.extract.pixels({ target: app.stage, frame: app.screen });
    const i = (Math.round(MIDDLE + y * ZOOM) * width + Math.round(MIDDLE + x * ZOOM)) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
  return { world, at };
}

/** A token's bar with its top edge 2 units below the middle of the picture, showing `current` of 100. */
async function bar(current: number): Promise<(x: number, y: number) => Pixel> {
  const { world, at } = await stage();
  const store: TokenUIStore = { getState: () => ({ grid: { size: 70 }, tokenSettings: { tokenRingSize: 1, hiddenResources: [], showNameplates: false } }) };
  const ui = new TokenUIRenderer(store as never);
  ui.resourceDefsProvider = () => [{ ...HP, defeatedWhenSpent: false, color: '#3b82f6' }];
  cleanup.push(() => ui.destroy());
  ui.getContainer().position.y = -31;
  world.addChild(ui.getContainer());
  ui.update({ id: 'a', kind: 'character', name: '', imagePath: '', x: 0, y: 0, resources: { hp: { current, max: 100 } } } as BaseToken & Partial<Character>, 62);
  return at;
}

const near = (a: Pixel, b: Pixel, by = 6): boolean => a.every((value, i) => Math.abs(value - b[i]!) <= by);
const FILL: Pixel = [59, 130, 246];
/** The middle of the bar's height, in UI units below the middle of the picture. */
const LINE = 7;

describe('the look of a token\'s bars and buttons', () => {
  it('takes the theme\'s own panel colour for the rim and follows another theme while it shows', async () => {
    document.body.className = 'theme-dark';
    document.body.style.setProperty('--background-primary', 'rgb(90, 20, 120)');
    const at = await bar(50);
    // Between the hairline and the well
    const rim = (): Pixel => at(0, 3.5);
    expect(near(rim(), [90, 20, 120])).toBe(true);
    document.body.style.setProperty('--background-primary', 'color-mix(in srgb, rgb(0, 100, 0), rgb(0, 200, 0))');
    canvasThemeChanged();
    expect(near(rim(), [0, 100, 0], 60) && !near(rim(), [90, 20, 120], 40)).toBe(true);
  });

  it('fills the bar to its share and keeps even a sliver inside the rounded end', async () => {
    const half = await bar(50);
    // Before the mark at its end, which a fill near its groove in lightness has
    expect(near(half(-3, LINE), FILL)).toBe(true);
    expect(near(half(1, LINE), FILL, 40)).toBe(false);
    const sliver = await bar(3);
    // A resting bar is 57 wide. Just inside its rim the end is still curving: filled on the middle line, the rim in its corner
    expect(near(sliver(-26.4, LINE), FILL)).toBe(true);
    expect(near(sliver(-27.2, LINE - 2.7), FILL, 40)).toBe(false);
  });

  it('draws a button in the theme\'s face with a glyph that comes forward under the pointer', async () => {
    document.body.className = 'theme-light';
    const { world, at } = await stage();
    const button = new MapButton('plus', 10);
    world.addChild(button);
    expect(near(at(5, 0), [255, 255, 255])).toBe(true);
    // The glyph is drawn in the theme's ink, and stronger under the pointer
    const quiet = at(0, 0)[0];
    button.setEmphasised(true);
    expect(at(0, 0)[0]).toBeLessThan(quiet);
    expect(near(at(24, 0), NOTHING)).toBe(true);
  });

  it.each([['theme-dark', '#1e1e1e', '#dadada', '#ffffff'], ['theme-light', '#ffffff', '#222222', '#000000']])('gives a button that is held the grey of a pressed - or + on a panel, whatever the accent (%s)', async (theme, face, ink, mono) => {
    document.body.className = theme;
    document.body.setAttribute('style', `--interactive-accent: #ff0000; --background-primary: ${face}; --text-normal: ${ink}; --mono-100: ${mono}`);
    const { world, at } = await stage();
    const beside = (button: MapButton): Pixel => {
      world.removeChildren();
      world.addChild(new MapButton('plus', 20), button);
      // Off the signs, whose strokes lie on the axes
      return at(5, 5);
    };
    const pressed = new MapButton('minus', 10, { onPanel: true });
    pressed.setPressed(true);
    const held = new MapButton('minus', 10);
    const rest = beside(held);
    held.setHeld(true);
    const lit = beside(held);
    expect(near(lit, beside(pressed))).toBe(true);
    expect(near(lit, rest)).toBe(false);
  });
});
