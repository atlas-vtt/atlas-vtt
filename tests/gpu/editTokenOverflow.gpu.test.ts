import '../setup/obsidianDom';
import { act, cleanup } from '@testing-library/react';
import { page } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { openEditToken } from './textFitLibrarySurfaces';

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = `:root { --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; }${css}`; });
afterEach(cleanup);

const one = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const width = (selector: string): number => Math.round(one(selector).getBoundingClientRect().width);
const TOKEN = '.atlas-token-card__look';
const pressOverflow = (): Promise<void> => press('.atlas-token-card__arc');

/** Clicks, and waits for what moves to stand. */
async function press(selector: string): Promise<void> {
  act(() => { one(selector).click(); });
  await new Promise((resolve) => setTimeout(resolve, 350));
}

describe('the overflow area in Edit token', () => {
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
