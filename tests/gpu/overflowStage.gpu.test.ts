import '../setup/obsidianDom';
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import css from '../../styles/main.scss?inline';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { discardCreatorDrafts } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** Among several cards of the token creator, the one whose overflow area is being set grows out of the grid and fills the pane. */

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = `:root { --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; }${css}`; });
beforeEach(() => { AssetService.resetInstance(); });
afterEach(() => { cleanup(); discardCreatorDrafts(); });

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const card = (name: string): HTMLElement => [...document.querySelectorAll<HTMLInputElement>('.atlas-token-card__name')].find((field) => field.value === name)!.closest<HTMLElement>('.atlas-token-card')!;
const pane = (): HTMLElement => document.querySelector<HTMLElement>('.atlas-token-creator__previews')!;
const box = (element: Element): number[] => { const { left, top, width, height } = element.getBoundingClientRect(); return [left, top, width, height].map(Math.round); };
const shown = (): string[] => [...document.querySelectorAll<HTMLElement>('.atlas-token-card')].filter((each) => getComputedStyle(each).visibility !== 'hidden').map((each) => each.querySelector('input')!.value);
async function press(element: Element, ms = 450): Promise<void> {
  act(() => { (element as HTMLElement).click(); });
  await wait(ms);
}
const handles = (name: string): Element => card(name).querySelector('.atlas-token-card__arc')!;

/** Fine stripes, which a copy too small for the size shown would turn grey. */
async function art(name: string): Promise<File> {
  const canvas = new OffscreenCanvas(1000, 1000);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 1000, 1000);
  context.fillStyle = '#000000';
  for (let x = 0; x < 1000; x += 4) context.fillRect(x, 0, 2, 1000);
  return new File([await canvas.convertToBlob({ type: 'image/png' })], `${name}.png`, { type: 'image/png' });
}

async function open(count: number): Promise<{ closed: ReturnType<typeof vi.fn> }> {
  const { app } = createInMemoryApp();
  await AssetService.getInstance(app).initialize();
  const files = await Promise.all(Array.from({ length: count }, (_, at) => art(`Wolf ${at}`)));
  const closed = vi.fn();
  const creator = createElement(TokenCreator, { isOpen: true, onClose: closed, initialFiles: files });
  render(createElement(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
    createElement(TooltipProvider, null, createElement('div', { className: 'atlas-vtt-plugin' }, creator))));
  await expect.poll(() => document.querySelectorAll('.atlas-token-card__look').length, { timeout: 15_000 }).toBeGreaterThan(Math.min(count, 3) - 1);
  await wait(500);
  return { closed };
}

describe('setting the overflow area of one of several tokens', () => {
  it.each([[1500, 940], [1280, 720]])('fills the pane with its card and puts it back where it was (%i × %i)', async (w, h) => {
    await page.viewport(w, h);
    await open(14);
    pane().scrollTop = 200;
    await wait(200);
    const name = shown().at(3)!;
    const [before, scrolled, top] = [box(card(name)), pane().scrollHeight, pane().scrollTop];

    await press(handles(name));
    const large = card(name).getBoundingClientRect();
    const room = pane().getBoundingClientRect();
    expect(shown()).toEqual([name]);
    // All of it in view, and as tall as the pane or as wide.
    expect(large.top).toBeGreaterThanOrEqual(room.top);
    expect(large.bottom).toBeLessThanOrEqual(room.bottom);
    expect(large.right).toBeLessThanOrEqual(room.right);
    expect(Math.max(large.height / room.height, large.width / room.width)).toBeGreaterThan(0.9);
    expect(large.width).toBeGreaterThan(before[2]! * 1.4);
    expect([pane().scrollTop, pane().scrollHeight]).toEqual([top, scrolled]);
    expect(card(name).querySelectorAll('.atlas-over-arc__handle')).toHaveLength(3);

    await press(handles(name));
    expect(box(card(name))).toEqual(before);
    expect(shown().length).toBeGreaterThan(3);
    expect(document.querySelectorAll('.atlas-over-arc__handle')).toHaveLength(0);
    expect(card(name).getAnimations().filter((each) => !(each instanceof CSSAnimation))).toHaveLength(0);
  });

  it('moves between the two without a jump', async () => {
    await page.viewport(1500, 940);
    await open(6);
    const widths: number[] = [];
    let going = true;
    const read = (): void => { if (!going) return; widths.push(card('Wolf 1').getBoundingClientRect().width); requestAnimationFrame(read); };
    const start = card('Wolf 1').getBoundingClientRect().width;
    requestAnimationFrame(read);
    await press(handles('Wolf 1'), 500);
    const opened = widths.splice(0);
    await press(handles('Wolf 1'), 500);
    going = false;
    const large = Math.max(...opened);
    for (const [way, sorted] of [[opened, (a: number, b: number) => a - b], [widths, (a: number, b: number) => b - a]] as const) {
      expect([...way].sort(sorted)).toEqual(way);
      expect(way.filter((each) => each > start + 5 && each < large - 5).length).toBeGreaterThan(0);
    }
  });

  it('ends on Escape, wherever in the creator the focus is, and only the next one closes the creator', async () => {
    await page.viewport(1500, 940);
    const { closed } = await open(4);
    await press(handles('Wolf 2'));
    act(() => { document.querySelector<HTMLElement>('.atlas-token-creator__window')!.focus(); });
    await userEvent.keyboard('{Escape}');
    await wait(450);
    expect([shown().length, closed.mock.calls.length]).toEqual([4, 0]);
    await userEvent.keyboard('{Escape}');
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('keeps the card of a lower row on the stage and in view as the window changes size, and Escape ends the stage first', async () => {
    await page.viewport(1800, 620);
    const { closed } = await open(40);
    pane().scrollTop = 1000;
    await wait(400);
    // The second card in view, on a lower row.
    const name = shown().filter((each) => card(each).getBoundingClientRect().top >= pane().getBoundingClientRect().top).at(1)!;
    const staged = card(name);
    await press(handles(name));
    // A stroke of the eraser, which undo takes back after the window changed size: the card was never mounted anew.
    await press(staged.querySelector('.atlas-eraser-tools button')!);
    const surface = staged.querySelector('.atlas-eraser__surface')!;
    const side = surface.getBoundingClientRect().width;
    await userEvent.click(surface, { position: { x: side * 0.6, y: side * 0.24 } });
    const mask = (): string => staged.querySelector<HTMLElement>('.atlas-token-card__look')!.style.getPropertyValue('--atlas-look-over-mask');
    const erased = mask();
    expect(erased).toContain('data:image/svg+xml');
    for (const [w, h] of [[1080, 620], [1800, 620]] as const) {
      await page.viewport(w, h);
      await wait(500);
      const large = staged.getBoundingClientRect();
      const room = pane().getBoundingClientRect();
      expect([staged.isConnected, shown()]).toEqual([true, [name]]);
      expect(large.top).toBeGreaterThanOrEqual(room.top);
      expect(large.bottom).toBeLessThanOrEqual(room.bottom);
    }
    const history = (way: string): Element => staged.querySelector(`.atlas-eraser-tools svg[class*="${way}"]`)!.closest('button')!;
    await press(history('undo'));
    expect(mask()).not.toBe(erased);
    await press(history('redo'));
    expect(mask()).toBe(erased);
    await page.viewport(1080, 620);
    await wait(500);
    act(() => { document.querySelector<HTMLElement>('.atlas-token-creator__window')!.focus(); });
    await userEvent.keyboard('{Escape}');
    await wait(450);
    expect(closed).not.toHaveBeenCalled();
    expect(shown()).toContain(name);
    // Back in its place, which is in view.
    const home = card(name).getBoundingClientRect();
    const room = pane().getBoundingClientRect();
    expect(home.top).toBeGreaterThanOrEqual(room.top - 1);
    expect(home.top).toBeLessThan(room.bottom);
    expect(card(name).classList.contains('atlas-token-card--staged')).toBe(false);
    expect(document.querySelectorAll('.atlas-over-arc__handle')).toHaveLength(0);
  });

  it('keeps the eraser\'s strokes as it shrinks and grows again, and shows the art as fine as the token keeps it', async () => {
    await page.viewport(1500, 940);
    await open(4);
    const picture = (): HTMLImageElement => card('Wolf 0').querySelector<HTMLImageElement>('.atlas-token-card__look img')!;
    expect(picture().naturalWidth).toBeLessThan(500);
    await press(handles('Wolf 0'));
    await expect.poll(() => picture().naturalWidth).toBeGreaterThanOrEqual(1000);
    await press(card('Wolf 0').querySelector('.atlas-eraser-tools button')!);
    const surface = card('Wolf 0').querySelector('.atlas-eraser__surface')!;
    const side = surface.getBoundingClientRect().width;
    await userEvent.click(surface, { position: { x: side * 0.6, y: side * 0.24 } });
    const mask = (): string => card('Wolf 0').querySelector<HTMLElement>('.atlas-token-card__look')!.style.getPropertyValue('--atlas-look-over-mask');
    const erased = mask();
    expect(erased).toContain('data:image/svg+xml');
    await press(handles('Wolf 0'));
    await press(handles('Wolf 0'));
    expect(mask()).toBe(erased);
  });

  it('gives the pane back where the card is taken out, or its art put inside the ring', async () => {
    await page.viewport(1500, 940);
    await open(4);
    await press(handles('Wolf 0'));
    await press(card('Wolf 0').querySelector('.atlas-token-card__remove')!);
    expect(shown()).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 3']);
    await press(handles('Wolf 1'));
    await press([...document.querySelectorAll('.atlas-token-creator__rings [role="radio"]')].find((each) => each.textContent === 'Cropped')!);
    expect(shown()).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 3']);
  });
});
