import '../setup/obsidianDom';
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { AdjustOver } from '../../src/app/ringPanel/AdjustOver';
import type { OverArc } from '../../src/app/tokenLooks/overArc';
import { PLAIN_LOOK, solidPicture } from '../helpers/lookFixtures';
import { touch } from './touchHarness';
import { openEditToken } from './textFitLibrarySurfaces';

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = `:root { --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; }${css}`; });
afterEach(cleanup);

const one = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const width = (selector: string): number => Math.round(one(selector).getBoundingClientRect().width);
const TOKEN = '.atlas-token-card__look';
async function pixel(x: number, y: number): Promise<number[]> {
  const shot = await page.elementLocator(one(TOKEN)).screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot}`;
  await image.decode();
  const context = new OffscreenCanvas(100, 100).getContext('2d')!;
  context.drawImage(image, 0, 0, 100, 100);
  return [...context.getImageData(x, y, 1, 1).data];
}

const pressOverflow = (): Promise<void> => press('.atlas-token-card__arc');

/** Clicks, and waits for what moves to stand. */
async function press(selector: string): Promise<void> {
  act(() => { one(selector).click(); });
  await new Promise((resolve) => setTimeout(resolve, 350));
}

describe('the overflow area in Edit token', () => {
  it('erases individual spots, undoes a stroke and restores the overflow after reopening', async () => {
    await page.viewport(1280, 720);
    await openEditToken([]);
    await pressOverflow();
    const tools = '.atlas-eraser-tools button';
    const toggle = () => press(tools);
    const mask = () => one(TOKEN).style.getPropertyValue('--atlas-look-over-mask');
    const original = mask();
    await toggle();
    const surface = one('.atlas-eraser__surface');
    const side = surface.getBoundingClientRect().width;
    const tap = (x: number) => userEvent.click(surface, { position: { x: x * side, y: 0.21 * side + 0.58 * side * 0.07 } });
    const kept = await pixel(80, 7);
    await tap(0.674);
    expect(await pixel(80, 7)).not.toEqual(kept);
    expect(await pixel(19, 7)).toEqual(kept);
    const first = mask();
    expect(first).toContain('data:image/svg+xml');
    expect(getComputedStyle(one(TOKEN), '::after').maskImage).toContain('data:image/svg+xml');
    await tap(0.6);
    expect(mask()).not.toBe(first);
    const buttons = document.querySelectorAll<HTMLButtonElement>(tools);
    act(() => buttons[1]!.click());
    expect(mask()).toBe(first);
    await pressOverflow();
    await pressOverflow();
    expect(mask()).toBe(first);
    await toggle();
    act(() => one('.atlas-eraser-tools .lucide-rotate-ccw').closest('button')!.click());
    expect(mask()).toBe(original);
    expect(await pixel(80, 7)).toEqual(kept);
  });

  it('saves a finger drag as one stroke relative to the placed token’s offset and scaled picture', async () => {
    await page.viewport(800, 700);
    const art = { picture: { kind: 'vault' as const, path: 'art.png' }, scale: 2, x: -0.1, y: 0 };
    const picture = solidPicture('#2040ff', 48, 64);
    const look = { shown: { ...PLAIN_LOOK, art }, pictureUrl: () => picture };
    const saved: (OverArc | null)[] = [];
    const panel = createElement(AdjustOver, { art: null, arc: { at: 0, width: 180 }, look, onDone: arc => saved.push(arc) });
    render(createElement('div', { className: 'atlas-vtt-plugin', style: { width: 400 } }, panel));
    await press('.atlas-eraser-tools button');
    const box = one('.atlas-eraser').getBoundingClientRect();
    const from = { x: box.left + box.width * 0.4, y: box.top - box.height * 0.1 };
    const to = { ...from, x: from.x + box.width * 0.3 };
    await touch.down(from);
    await touch.glide([from], [to]);
    await touch.up();
    expect(saved).toHaveLength(0);
    await press('.atlas-adjust-opening__actions button:last-child');
    expect(saved[0]?.erasures).toHaveLength(1);
    const stroke = saved[0]!.erasures![0]!;
    // 10 % of the token as it is unzoomed: art twice its size is seen at 83 %, so all of it is in view.
    expect(stroke[0]).toBe(302);
    expect(Math.abs(stroke[1]!)).toBeLessThan(30);
    expect(Math.abs(stroke[2]! + 3000)).toBeLessThan(30);
    expect(Math.abs(stroke.at(-2)! - 1500)).toBeLessThan(30);
  });

  it.each([[1500, 900, []], [1500, 900, ['Beast', 'Forest']], [1280, 720, []], [480, 800, []]] as const)('is set on a larger token, all of it in view, and leaves the token as large as it was (%i × %i, tags %j)', async (w, h, tags) => {
    await page.viewport(w, h);
    await openEditToken([...tags]);
    const before = width(TOKEN);

    await pressOverflow();
    const large = width(TOKEN);
    expect(document.querySelectorAll('.atlas-over-arc__handle')).toHaveLength(3);
    const pane = one('.atlas-token-creator__previews');
    if (w > 600) {
      expect(large).toBeGreaterThan(before);
      expect(pane.scrollHeight).toBeLessThanOrEqual(pane.clientHeight);
    }
    if (w === 1500) expect(large).toBeGreaterThan(before * 1.5);
    expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth);

    await pressOverflow();
    const after = width(TOKEN);
    expect(document.querySelectorAll('.atlas-over-arc__handle')).toHaveLength(0);
    if (w > 600) expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
    expect(after).toBeLessThanOrEqual(large);
  });
});
