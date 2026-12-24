import '../../styles/main.scss';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { TokenPortrait } from '../../src/app/packages/components/shared/TokenPortrait';
import type { PictureRef, ShownLook } from '../../src/app/tokenLooks/shownLook';
import { animatedImageBytes } from '../fixtures/animatedImageFixtures';
import { tokenVideoWebm } from '../fixtures/tokenVideoFixture';
import { ownRing, PLAIN_LOOK, solidPicture } from '../helpers/lookFixtures';

/** Moving rings and effects on a card or a tile, read from what the page paints: red and blue frames over a yellow still. */

const SIDE = 100;
const FILES: Record<string, string> = {};
let host: HTMLElement;
let root: Root;

beforeEach(() => {
  FILES['still.png'] = solidPicture('#ffff00');
  FILES['flame.gif'] = URL.createObjectURL(new Blob([animatedImageBytes('gif')], { type: 'image/gif' }));
  FILES['flame.webm'] = URL.createObjectURL(new Blob([tokenVideoWebm()], { type: 'video/webm' }));
  host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  host.style.cssText = `position:fixed;inset:0 auto auto 0;width:${SIDE}px;height:${SIDE}px;background:#000`;
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const url of Object.values(FILES)) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  vi.restoreAllMocks();
});

const pictureUrl = (picture: PictureRef): string | null => (picture.kind === 'vault' ? FILES[picture.path] ?? null : null);
const ringOf = (path: string, colour: string | null = null): ShownLook =>
  ({ ...PLAIN_LOOK, colour, ring: ownRing('still.png', { animation: { kind: 'vault', path }, recolours: true }) });

function show(shown: ShownLook, moving = true, count = 1): void {
  const looks = Array.from({ length: count }, (_, key) => React.createElement(TokenPortrait, { key, src: null, look: { shown, pictureUrl }, alt: '', moving, style: { position: 'absolute', inset: 0 } }));
  act(() => root.render(React.createElement(React.Fragment, null, looks)));
}

async function middle(): Promise<[number, number, number]> {
  const base64 = await page.elementLocator(host).screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const context = new OffscreenCanvas(SIDE, SIDE).getContext('2d')!;
  context.drawImage(image, 0, 0, SIDE, SIDE);
  const [r, g, b] = context.getImageData(SIDE / 2, SIDE / 2, 1, 1).data;
  return [r!, g!, b!];
}

const near = (wanted: readonly number[]) => ([r, g, b]: readonly number[]): boolean => [r, g, b].every((value, index) => Math.abs(value! - wanted[index]!) < 26);
const RED = near([254, 0, 0]);
const BLUE = near([0, 0, 254]);
const STILL = near([255, 255, 0]);

/** Every colour the middle shows until all of `wanted` were seen, each named; fails on one that is neither those nor the still. */
async function shows(...wanted: ReturnType<typeof near>[]): Promise<void> {
  const seen = new Set<number>();
  const end = performance.now() + 8000;
  while (seen.size < wanted.length && performance.now() < end) {
    const at = await middle();
    const index = wanted.findIndex((colour) => colour(at));
    if (index >= 0) seen.add(index);
    else expect(at, 'a colour that is neither the still nor a frame').toSatisfy(STILL);
  }
  expect([...seen].sort()).toEqual(wanted.map((_, index) => index));
}

describe('a portrait where a ring is chosen', () => {
  it.each(['flame.gif', 'flame.webm'])('moves the ring of %s, its still until then and no gap between', async (path) => {
    show(ringOf(path));
    await shows(RED, BLUE);
  });

  it('dyes a ring\'s video as the map does', async () => {
    show(ringOf('flame.webm', '#00ff00'));
    const seen = new Set<string>();
    const end = performance.now() + 8000;
    while (seen.size < 2 && performance.now() < end) {
      const at = await middle();
      if (near([0, 76, 0])(at)) seen.add('red');
      if (near([0, 28, 0])(at)) seen.add('blue');
    }
    expect([...seen].sort()).toEqual(['blue', 'red']);
  });

  it('moves an effect', async () => {
    show({ ...PLAIN_LOOK, ring: null, effects: [{ picture: { kind: 'vault', path: 'still.png' }, animation: { kind: 'vault', path: 'flame.webm' }, span: 1, at: 'front', tinted: false }] });
    await shows(RED, BLUE);
  });

  it('plays one video for all cards that show it, and frees it with the last', async () => {
    const videos: HTMLVideoElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const element = createElement(tag, options);
      if (element instanceof HTMLVideoElement) videos.push(element);
      return element;
    });
    show(ringOf('flame.webm'), true, 40);
    await shows(RED);
    expect(videos).toHaveLength(1);
    show(ringOf('flame.gif'), true, 1);
    await vi.waitFor(() => expect(videos[0]!.paused && !videos[0]!.hasAttribute('src')).toBe(true));
  });
});

it('shows the still in a list', async () => {
  show(ringOf('flame.gif'), false);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(await middle()).toSatisfy(STILL);
});
