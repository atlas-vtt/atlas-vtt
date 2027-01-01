import '../setup/obsidianDom';
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { cdp, page, userEvent } from 'vitest/browser';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { AdjustOver } from '../../src/app/ringPanel/AdjustOver';
import type { OverArc } from '../../src/app/tokenLooks/overArc';
import { PLAIN_LOOK, solidPicture } from '../helpers/lookFixtures';
import { openEditToken } from './textFitLibrarySurfaces';
import { touch } from './touchHarness';

/** Looking closer while the eraser is on: by the wheel at the pointer, moved by the right button or two fingers. */

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = `:root { --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; }${css}`; });
beforeEach(() => page.viewport(1280, 900));
afterEach(cleanup);

const one = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const press = async (selector: string): Promise<void> => { act(() => { one(selector).click(); }); await wait(300); };
type Spot = { x: number; y: number };

async function mouse(type: string, { x, y }: Spot, more: Record<string, unknown> = {}): Promise<void> {
  const host = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  await cdp().send('Input.dispatchMouseEvent', { type, x: host.left + (x * host.width) / window.innerWidth, y: host.top + (y * host.height) / window.innerHeight, button: 'none', buttons: 0, ...more } as never);
  await wait(30);
}
const wheel = (at: Spot, deltaY: number): Promise<void> => mouse('mouseWheel', at, { deltaX: 0, deltaY });
async function drag(from: Spot, to: Spot, button: 'left' | 'right'): Promise<void> {
  const buttons = button === 'left' ? 1 : 2;
  await mouse('mouseMoved', from);
  await mouse('mousePressed', from, { button, buttons, clickCount: 1 });
  for (let step = 1; step <= 6; step++) await mouse('mouseMoved', { x: from.x + ((to.x - from.x) * step) / 6, y: from.y + ((to.y - from.y) * step) / 6 }, { button, buttons });
  await mouse('mouseReleased', to, { button, clickCount: 1 });
}

/** The ring panel's stage over blue art twice the token's size, its eraser on; `saved` once Save is pressed. */
async function stage(): Promise<{ save: () => Promise<OverArc> }> {
  const picture = solidPicture('#2040ff', 64, 64);
  const look = { shown: { ...PLAIN_LOOK, art: { picture: { kind: 'vault' as const, path: 'art.png' }, scale: 2, x: 0, y: 0 } }, pictureUrl: () => picture };
  const saved: (OverArc | null)[] = [];
  render(createElement('div', { className: 'atlas-vtt-plugin', style: { width: 600 } }, createElement(AdjustOver, { art: null, arc: { at: 0, width: 180 }, look, onDone: (arc) => saved.push(arc) })));
  await press('.atlas-eraser-tools button');
  return { save: async () => { await press('.atlas-adjust-opening__actions button:last-child'); return saved[0]!; } };
}
/** The zoom `stage`'s art is all seen at. */
const WHOLE = 0.5 / 0.58 / 1.04;
const token = (): DOMRect => one('.atlas-eraser').getBoundingClientRect();
/** Where on the token, in its sides from its corner, a spot of the screen lies. */
const on = ({ x, y }: Spot): Spot => { const box = token(); return { x: (x - box.left) / box.width, y: (y - box.top) / box.height }; };
const zoomSaid = (): string => one('.atlas-eraser-tools__zoom').textContent!;

describe('the eraser of the overflow area', () => {
  it('zooms at the pointer, token and eraser as one, and erases finer under it', async () => {
    const { save } = await stage();
    const box = token();
    const at = { x: box.left + box.width * 0.7, y: box.top - box.height * 0.1 };
    const spot = on(at);
    const bar = one('.atlas-eraser-tools').getBoundingClientRect();
    for (let step = 0; step < 6; step++) await wheel(at, -100);
    const zoom = token().width / box.width;
    expect(zoom).toBeCloseTo(Math.exp(1.5), 1);
    // Art twice the token's size starts at 83 %, where all of it is in view.
    expect(zoomSaid()).toBe(`${Math.round(zoom * WHOLE * 100)}%`);
    expect(on(at).x).toBeCloseTo(spot.x, 2);
    expect(on(at).y).toBeCloseTo(spot.y, 2);
    const portrait = one('.atlas-token-portrait').getBoundingClientRect();
    for (const side of ['left', 'top', 'width'] as const) expect(Math.abs(portrait[side] - token()[side])).toBeLessThan(1);
    // The bar over it stays as large and where it was.
    expect(one('.atlas-eraser-tools').getBoundingClientRect()).toEqual(bar);

    await mouse('mouseMoved', at);
    const brush = one('.atlas-eraser__brush').getBoundingClientRect().width;
    expect((brush / box.width) * WHOLE).toBeCloseTo(0.1, 2);
    await drag(at, { x: at.x + 60, y: at.y }, 'left');
    const { erasures } = await save();
    const [radius, u, v, ...rest] = erasures![0]!;
    // 10 % of the token on the screen, in ten-thousandths of art twice its size, that many times finer.
    expect(radius).toBeCloseTo(250 / (zoom * WHOLE), -1);
    expect(u! / 10_000).toBeCloseTo((spot.x - 0.5) / 2, 2);
    expect(v! / 10_000).toBeCloseTo((spot.y - 0.5) / 2, 2);
    // A straight stroke is kept as its two ends.
    expect(rest).toHaveLength(2);
  });

  it('moves with the right button, which erases nothing, and shows all of the token again by its button and when it is put away', async () => {
    const { save } = await stage();
    const box = token();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    for (let step = 0; step < 5; step++) await wheel(centre, -100);
    const before = token();
    await drag(centre, { x: centre.x + 80, y: centre.y - 50 }, 'right');
    expect([token().left - before.left, token().top - before.top].map(Math.round)).toEqual([80, -50]);
    await press('.atlas-eraser-tools__zoom');
    expect([Math.round(token().width), zoomSaid()]).toEqual([Math.round(box.width), '83%']);
    for (let step = 0; step < 5; step++) await wheel(centre, -100);
    await press('.atlas-eraser-tools button');
    expect(Math.round(one('.atlas-token-portrait').getBoundingClientRect().width)).toBe(Math.round(box.width));
    await press('.atlas-eraser-tools button');
    expect(zoomSaid()).toBe('83%');
    expect((await save()).erasures).toBeUndefined();
  });

  it('zooms with two fingers, and takes back what the first one drew on its way down', async () => {
    const { save } = await stage();
    const box = token();
    const [y, x] = [box.top + box.height * 0.3, box.left + box.width / 2];
    await touch.down({ x: x - 30, y });
    await touch.down({ x: x - 30, y }, { x: x + 30, y });
    await touch.glide([{ x: x - 30, y }, { x: x + 30, y }], [{ x: x - 90, y }, { x: x + 90, y }]);
    await touch.up();
    expect(token().width / box.width).toBeGreaterThan(2.5);
    expect((await save()).erasures).toBeUndefined();
  });

  it('erases on the card just under the pointer, however far in', async () => {
    await openEditToken([]);
    await press('.atlas-token-card__arc');
    await wait(300);
    await press('.atlas-eraser-tools button');
    const box = token();
    // In the art over the ring, near its top.
    const at = { x: box.left + box.width * 0.6, y: box.top + box.height * 0.03 };
    for (let step = 0; step < 7; step++) await wheel(at, -100);
    const colour = async (spot: Spot): Promise<number[]> => {
      const shot = await page.screenshot({ save: false, base64: true }) as unknown as { base64?: string } | string;
      const image = new Image();
      image.src = `data:image/png;base64,${typeof shot === 'string' ? shot : shot.base64}`;
      await image.decode();
      const context = new OffscreenCanvas(window.innerWidth, window.innerHeight).getContext('2d')!;
      context.drawImage(image, 0, 0, window.innerWidth, window.innerHeight);
      return [...context.getImageData(Math.round(spot.x), Math.round(spot.y), 1, 1).data];
    };
    const beside = { x: at.x + box.width * 0.2, y: at.y };
    const [here, there] = [await colour(at), await colour(beside)];
    await drag(at, { x: at.x + 2, y: at.y }, 'left');
    await mouse('mouseMoved', { x: 5, y: 5 });
    await wait(200);
    expect(await colour(at)).not.toEqual(here);
    expect(await colour(beside)).toEqual(there);
  });
});

describe('undo and redo while the overflow area is set', () => {
  /** The strokes on the card, as its art over the ring is cut by them, and its arc, as its handles say it. */
  const strokes = (): number => (one('.atlas-token-card__look').style.getPropertyValue('--atlas-look-over-mask').match(/%3Cpath/g) ?? []).length;
  const turn = (): string => one('.atlas-over-arc__handle--turn').getAttribute('aria-valuenow')!;
  const keys = async (typed: string): Promise<void> => { await userEvent.keyboard(typed); await wait(80); };
  const [undo, redo, redoAlt] = ['{Control>}z{/Control}', '{Control>}{Shift>}Z{/Shift}{/Control}', '{Control>}y{/Control}'];
  const tool = (icon: string): HTMLButtonElement => one(`.atlas-eraser-tools .lucide-${icon}`).closest('button')!;

  async function onCard(): Promise<(at: number) => Promise<void>> {
    await openEditToken([]);
    await press('.atlas-token-card__arc');
    await wait(300);
    await press('.atlas-eraser-tools button');
    const box = token();
    return (at) => drag({ x: box.left + box.width * at, y: box.top + box.height * 0.05 }, { x: box.left + box.width * at + 8, y: box.top + box.height * 0.05 }, 'left');
  }

  it('takes strokes back and makes them again by the keys, a stroke a step, and a new one ends what could be made again', async () => {
    const erase = await onCard();
    for (const at of [0.35, 0.5, 0.65]) await erase(at);
    expect(strokes()).toBe(3);
    await keys(undo);
    await keys(undo);
    expect([strokes(), tool('redo-2').disabled]).toEqual([1, false]);
    await keys(redo);
    expect(strokes()).toBe(2);
    await keys(redoAlt);
    expect([strokes(), tool('redo-2').disabled]).toEqual([3, true]);
    await keys(undo);
    await erase(0.4);
    expect([strokes(), tool('redo-2').disabled]).toEqual([3, true]);
    for (let step = 0; step < 5; step++) await keys(undo);
    expect([strokes(), tool('undo-2').disabled]).toEqual([0, true]);
  });

  it('gives back what Restore all took, by the buttons too', async () => {
    const erase = await onCard();
    for (const at of [0.4, 0.6]) await erase(at);
    act(() => tool('rotate-ccw').click());
    expect(strokes()).toBe(0);
    act(() => tool('undo-2').click());
    expect(strokes()).toBe(2);
    act(() => tool('redo-2').click());
    expect(strokes()).toBe(0);
  });

  it('takes back a handle moved, in the order things were done, and strokes made before the token was opened again', async () => {
    const erase = await onCard();
    await erase(0.5);
    await press('.atlas-eraser-tools button');
    const start = turn();
    const handle = one('.atlas-over-arc__handle--turn').getBoundingClientRect();
    const at = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await drag(at, { x: at.x + 90, y: at.y + 40 }, 'left');
    expect(turn()).not.toBe(start);
    await keys(undo);
    expect([turn(), strokes()]).toEqual([start, 1]);
    // Put away and brought out again, the steps are gone, the strokes are not.
    await press('.atlas-token-card__arc');
    await press('.atlas-token-card__arc');
    await keys(undo);
    expect(strokes()).toBe(0);
    await keys(redo);
    expect(strokes()).toBe(1);
  });

  it('leaves a name being typed its own undo, and has the keys back with the next stroke', async () => {
    const erase = await onCard();
    await erase(0.4);
    await userEvent.click(one('.atlas-token-card__name'));
    await keys(undo);
    expect(strokes()).toBe(1);
    await erase(0.6);
    await keys(undo);
    expect(strokes()).toBe(1);
  });
});

describe('art that reaches far past its card', () => {
  /** Art three times the token, blue only in the corner far below on the right, on the stage or at its eraser. */
  async function far(): Promise<{ save: () => Promise<OverArc> }> {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [300, 300];
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#0000ff';
    context.fillRect(270, 270, 24, 24);
    const picture = canvas.toDataURL();
    const look = { shown: { ...PLAIN_LOOK, art: { picture: { kind: 'vault' as const, path: 'art.png' }, scale: 3, x: 0, y: 0 } }, pictureUrl: () => picture };
    const saved: (OverArc | null)[] = [];
    render(createElement('div', { className: 'atlas-vtt-plugin', style: { width: 600 } }, createElement(AdjustOver, { art: null, arc: { at: 135, width: 180 }, look, onDone: (arc) => saved.push(arc) })));
    await wait(200);
    return { save: async () => { await press('.atlas-adjust-opening__actions button:last-child'); return saved[0]!; } };
  }
  /** Where the middle of the blue corner is on the screen: 1.32 token diameters from the token's middle, both ways. */
  const corner = (): Spot => { const box = one('.atlas-token-portrait').getBoundingClientRect(); return { x: box.left + box.width * 1.82, y: box.top + box.height * 1.82 }; };
  const inside = ({ x, y }: Spot): boolean => { const well = one('.atlas-adjust-over__stage').getBoundingClientRect(); return x > well.left && x < well.right && y > well.top && y < well.bottom; };

  it('is all in view as the overflow area is set, its handles as large as ever, and as the eraser is taken', async () => {
    await far();
    expect(inside(corner())).toBe(true);
    expect(one('.atlas-over-arc__handle--end').getBoundingClientRect().width).toBeCloseTo(13, 0);
    await press('.atlas-eraser-tools button');
    expect(inside(corner())).toBe(true);
    expect(zoomSaid()).not.toBe('100%');
  });

  it('can be reached and erased from close by, and stays where it was drawn', async () => {
    const { save } = await far();
    await press('.atlas-eraser-tools button');
    const well = one('.atlas-adjust-over__stage').getBoundingClientRect();
    const middle = { x: well.left + well.width / 2, y: well.top + well.height / 2 };
    for (let step = 0; step < 8; step++) await wheel(middle, -100);
    expect(inside(corner())).toBe(false);
    // As far as it goes, with several drags.
    for (let step = 0; step < 12 && !inside(corner()); step++) await drag({ x: well.right - 20, y: well.bottom - 60 }, { x: well.left + 20, y: well.top + 20 }, 'right');
    expect(inside(corner())).toBe(true);
    const at = corner();
    await drag(at, { x: at.x + 5, y: at.y }, 'left');
    const [, u, v] = (await save()).erasures![0]!;
    // 282 of 300 pixels across, in ten-thousandths from the art's middle.
    expect(Math.abs(u! - 4400)).toBeLessThan(60);
    expect(Math.abs(v! - 4400)).toBeLessThan(60);
  });
});
