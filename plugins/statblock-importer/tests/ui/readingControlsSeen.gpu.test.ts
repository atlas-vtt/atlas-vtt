import { afterEach, beforeAll, describe, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';

/** The page field open in the bar, and the top row while players are shown a handout, in a dark and a light theme (screenshots, for the eye: nothing here is asserted). */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('reading controls (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    it(`the page field and the take-back in the top row, ${theme}`, async () => {
      book = await openToolBook({ mode: 'floating', width: 1100, height: 700, theme, page: 3 });
      await settle();
      act(() => book?.host.querySelector<HTMLButtonElement>('button.asi-book-bar__where')?.click());
      await settle();
      await page.screenshot({ path: `__screenshots__/controls-page-field-${theme}.png` });
      act(() => book?.handout.set(true));
      await settle();
      await page.screenshot({ path: `__screenshots__/controls-take-back-${theme}.png` });
    });
  }
});
