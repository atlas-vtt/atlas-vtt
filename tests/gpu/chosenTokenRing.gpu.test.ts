import '../../styles/main.scss';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Container, Sprite, WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { Plugin } from 'obsidian';
import { TokenPortrait } from '../../src/app/packages/components/shared/TokenPortrait';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { setTokenRingStyle, TOKEN_RINGS, type TokenRingStyle } from '../../src/app/pixi/token-renderer/tokenRingStyle';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { registerTokenRingStyleSync } from '../../src/app/plugin/tokenRingStyleSync';
import { SettingsService } from '../../src/app/services/SettingsService';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** The rings besides the stylesheet's iron one as the map draws it and as a portrait shows it, with and without a colour. */

const SIDE = 200;
const NO_ART = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const h = React.createElement;
const cleanups: (() => void)[] = [];
const renderer = new WebGLRenderer();
let settings: SettingsService;
let factory: SpriteFactory;
let host: HTMLElement;
let root: Root;

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, backgroundColor: 0x000000, antialias: false });
  const { app } = createInMemoryApp();
  settings = new SettingsService(app);
  await settings.initialize();
  const workspace = { containerEl: { doc: document }, iterateAllLeaves: () => undefined, on: () => ({}), offref: () => undefined };
  registerTokenRingStyleSync({ app: { workspace }, register: (cleanup: () => void) => cleanups.push(cleanup) } as unknown as Plugin, settings);
  factory = new SpriteFactory({ getOptions: () => ({ size: 70, type: 'square' }) } as unknown as GridSystem);
  host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  host.style.cssText = `position:fixed;inset:0 auto auto 0;width:${SIDE}px;height:${SIDE}px;background:#000`;
  root = createRoot(host);
});

afterAll(() => {
  act(() => root.unmount());
  host.remove();
  for (const cleanup of cleanups) cleanup();
  setTokenRingStyle('iron');
  renderer.destroy();
});

type Rgb = [number, number, number];

/** The mean colour of a picture `SIDE` wide, its centre left out, where a token's art would be. */
function meanOf(picture: CanvasImageSource): Rgb {
  const context = new OffscreenCanvas(SIDE, SIDE).getContext('2d')!;
  context.drawImage(picture, 0, 0, SIDE, SIDE);
  const { data } = context.getImageData(0, 0, SIDE, SIDE);
  const sum: Rgb = [0, 0, 0];
  let count = 0;
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const far = Math.hypot(x - SIDE / 2, y - SIDE / 2) / (SIDE / 2);
      if (far < 0.8 || far > 0.95) continue;
      count++;
      for (const channel of [0, 1, 2] as const) sum[channel] += data[(y * SIDE + x) * 4 + channel]!;
    }
  }
  return sum.map((value) => value / count) as Rgb;
}

function onMap(colour: string): Rgb {
  const token = Object.assign(new Container(), { tokenSize: SIDE, tokenData: {} }) as unknown as TokenGroupContainer;
  const ring = factory.createTokenRing(token, colour) as Sprite;
  expect(ring).toBeInstanceOf(Sprite);
  ring.width = ring.height = SIDE;
  token.position.set(SIDE / 2);
  renderer.render(token);
  return meanOf(renderer.canvas);
}

async function inPortrait(colour: string): Promise<Rgb> {
  act(() => root.render(h(TokenPortrait, { src: NO_ART, alt: '', ringColor: colour, style: { width: SIDE } })));
  const ring = host.querySelector<HTMLElement>('.atlas-token-ring')!;
  const image = new Image();
  image.src = /url\("([^"]+)"\)/.exec(getComputedStyle(ring).backgroundImage)![1]!;
  await image.decode();
  const shot = await page.screenshot({ element: host, base64: true, save: false });
  const picture = new Image();
  picture.src = `data:image/png;base64,${typeof shot === 'string' ? shot : shot.base64}`;
  await picture.decode();
  return meanOf(picture);
}

const CHOSEN = (Object.keys(TOKEN_RINGS) as TokenRingStyle[]).filter((style) => style !== 'iron');

it.each(CHOSEN)('%s has its own colour without one and dyed in a token\'s colour, on the map as in a portrait', async (style) => {
  let redraw = (): void => undefined;
  factory.setTokenRingTextureReadyCallback(() => redraw());
  // From here on: the ring before it, already loaded, calls back at once.
  const redrawn = new Promise<void>((resolve) => { redraw = resolve; });
  settings.set('tokenRing', style);
  await redrawn;

  for (const colour of ['#ffffff', '#2563eb', '#dc2626', '#9333ea']) {
    const [map, portrait] = [onMap(colour), await inPortrait(colour)];
    for (const channel of [0, 1, 2] as const) expect(Math.abs(map[channel] - portrait[channel]), `${colour}: ${map.join()} on the map, ${portrait.join()} in a portrait`).toBeLessThan(4);
    if (colour === '#ffffff') {
      if (style === 'iron-slim') expect(Math.max(...map) / Math.min(...map), map.join()).toBeLessThan(1.1);
      else for (const [more, less] of [[0, 1], [1, 2]] as const) expect(map[more]).toBeGreaterThan(map[less] * 1.2);
    } else {
      // The colour's own proportions, none of the brown left in them
      const wanted = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));
      const strongest = wanted.indexOf(Math.max(...wanted)) as 0 | 1 | 2;
      for (const channel of [0, 1, 2] as const) expect(map[channel] / map[strongest]).toBeCloseTo(wanted[channel]! / wanted[strongest]!, 1);
    }
  }
});
