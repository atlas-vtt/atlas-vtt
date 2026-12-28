import '../setup/obsidianDom';
import { act, cleanup } from '@testing-library/react';
import { page } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { openCreator, openEditToken } from './textFitLibrarySurfaces';

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = css; });
afterEach(cleanup);

const one = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const box = (selector: string): DOMRect => one(selector).getBoundingClientRect();
const press = async (element: HTMLElement): Promise<void> => {
  act(() => { element.click(); });
  await new Promise((resolve) => setTimeout(resolve, 250));
};
const button = (scope: string, name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`${scope} button`)].find((each) => each.textContent?.trim() === name)!;
const ring = (name: string): HTMLElement => one(`.atlas-ring-tile__choose[aria-label="${name}"]`);
const at = ({ left, top, width, height }: DOMRect): number[] => [left, top, width, height].map(Math.round);
/** The creator's parts and the sidebar's, by where they stand. */
const layout = (): number[][] => ['.atlas-token-creator__rail', '.atlas-token-creator__previews', '.atlas-token-creator__rings', '.atlas-ring-panel__search', '.atlas-ring-tiles', '.atlas-ring-panel__options', '.atlas-ring-tile', '.atlas-token-creator__selection', '.atlas-token-creator__rail > :last-child'].map((part) => at(box(part)));

describe('the token window', () => {
  it.each([[2200, 1300], [1920, 1080], [1280, 720], [480, 800]])('gives Edit token the same room as Create tokens at %i × %i', async (width, height) => {
    await page.viewport(width, height);
    const creator = await openCreator('token');
    const bounds = at(creator.getBoundingClientRect());
    cleanup();

    await openEditToken([]);
    expect(at(box('.atlas-token-creator__window'))).toEqual(bounds);
  });
});

describe('the ring sidebar of Create tokens', () => {
  it('stands at the window\'s end, search above the rings and the options at its foot, with larger rings than the panel over the map', async () => {
    await page.viewport(1500, 900);
    await openCreator('token');
    const [shell, previews, rings, search, tiles, options] = ['.atlas-token-creator__window', '.atlas-token-creator__previews', '.atlas-token-creator__rings', '.atlas-ring-panel__search', '.atlas-ring-tiles', '.atlas-ring-panel__options'].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect, DOMRect, DOMRect];
    expect(rings.left).toBeGreaterThanOrEqual(previews.right - 1);
    expect(Math.abs(rings.height - shell.height)).toBeLessThan(4);
    expect(search.bottom).toBeLessThanOrEqual(tiles.top + 1);
    expect(tiles.bottom).toBeLessThanOrEqual(options.top + 1);
    expect(rings.bottom - options.bottom).toBeLessThan(2);
    expect(getComputedStyle(one('.atlas-ring-tiles')).overflowY).toBe('auto');
    expect(box('.atlas-ring-tile__figure').width).toBeGreaterThan(90);
    // The close button keeps the window's corner, clear of the search below it
    const close = box('.atlas-token-creator__header .atlas-close-btn');
    expect(shell.right - close.right).toBeLessThan(16);
    expect(close.bottom).toBeLessThanOrEqual(search.top + 1);
  });

  it('moves nothing, whatever is selected and whichever ring is chosen', async () => {
    await page.viewport(1500, 900);
    await openCreator('token');
    const before = layout();
    await press(ring('Oak'));
    expect(layout()).toEqual(before);
    await press(ring('No ring'));
    expect(layout()).toEqual(before);
    await press(button('.atlas-token-creator__selection', 'None'));
    expect(one('.atlas-ring-tiles').getAttribute('aria-disabled')).toBe('true');
    expect(layout()).toEqual(before);
    await press(one('.atlas-token-card__check'));
    expect(one('.atlas-ring-tiles').getAttribute('aria-disabled')).toBeNull();
    expect(layout()).toEqual(before);
  });

  it('fits five cards side by side on a screen 1920 px wide, and nothing past the window where it is narrower', async () => {
    const columns = (): string => getComputedStyle(one('.atlas-token-creator__grid')).getPropertyValue('--atlas-grid-columns');
    await page.viewport(1920, 1050);
    await openCreator('token');
    expect(columns()).toBe('5');
    await page.viewport(1280, 720);
    await expect.poll(columns).toBe('2');
    const [shell, rings] = ['.atlas-token-creator__window', '.atlas-token-creator__rings'].map(box) as [DOMRect, DOMRect];
    expect(shell.bottom).toBeLessThanOrEqual(720);
    expect(rings.right).toBeLessThanOrEqual(shell.right + 1);
  });

  it.each([[820, 1100], [480, 800]])('leaves nothing out of reach in a window of %i × %i', async (width, height) => {
    await page.viewport(width, height);
    await openCreator('token');
    const shell = one('.atlas-token-creator__window');
    expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
    const parts = ['.atlas-token-creator__rail', '.atlas-token-creator__previews', '.atlas-token-creator__rings'].map(box);
    for (const part of parts) {
      expect(part.width).toBeGreaterThan(200);
      expect(part.height).toBeGreaterThan(150);
    }
    // No part lies on another
    parts.forEach((a, index) => parts.slice(index + 1).forEach((b) => {
      expect(Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1).toBe(false);
    }));
    expect(box('.atlas-ring-tiles').height).toBeGreaterThan(200);
  });
});
