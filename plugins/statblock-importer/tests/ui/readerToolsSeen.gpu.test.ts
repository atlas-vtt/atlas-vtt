import { afterEach, beforeAll, describe, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openToolBook, type Theme, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * A book in its panel as the importer's stylesheet lays it out, read and with the token tool on, at the sizes and in
 * the places a panel takes, in a dark and a light theme (screenshots, for the eye: nothing here is asserted).
 */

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

function toolButton(opened: ToolBook): HTMLButtonElement {
  const button = opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`);
  if (!button) throw new Error('no token tool');
  return button;
}

/** Turns the token tool on and gives the pages in view two tokens. */
async function withTokens(opened: ToolBook): Promise<void> {
  act(() => toolButton(opened).click());
  await settle(100);
  const work = opened.job.tokens;
  if (!work) throw new Error('no token work');
  const at = opened.job.reader.store.getState().page;
  act(() => {
    work.book.edit({ type: 'addToken', crop: { page: at, rect: [80, 120, 260, 300] }, name: 'Barrow Wight' });
    work.book.edit({ type: 'addToken', crop: { page: at + 1, rect: [330, 260, 470, 400] }, name: 'Mire Hag' });
  });
  await settle();
}

const PLACES: readonly (readonly [string, ToolBookPlace])[] = [
  ['floating', { mode: 'floating', width: 1100, height: 700 }],
  ['narrow', { mode: 'floating', width: 640, height: 640, layout: 'single' }],
  ['compact', { mode: 'floating', width: 534, height: 640, layout: 'single' }],
  ['full', { mode: 'full' }],
];

describe('a book read and with its token tool on (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    for (const [name, place] of PLACES) {
      it(`${name}, ${theme}`, async () => {
        book = await openToolBook({ ...place, theme, page: 3 });
        await settle();
        await page.screenshot({ path: `__screenshots__/tools-${name}-${theme}-reading.png` });
        await withTokens(book);
        await page.screenshot({ path: `__screenshots__/tools-${name}-${theme}-tokens.png` });
        const list = book.host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.side.tokensShow')}"]`);
        if (!list) return;
        act(() => list.click());
        await settle();
        await page.screenshot({ path: `__screenshots__/tools-${name}-${theme}-list.png` });
      });
    }

    it(`an import pressed in a compact panel: what the bar says with the sheet closed, and the sheet opened, ${theme}`, async () => {
      book = await openToolBook({ mode: 'floating', width: 534, height: 640, theme, layout: 'single', page: 3 });
      await settle();
      await withTokens(book);
      const work = book.job.tokens;
      await act(async () => work?.book.save());
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-imported-${theme}-bar.png` });
      act(() => book?.host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.side.tokensShow')}"]`)?.click());
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-imported-${theme}-sheet.png` });
    });

    it(`in Zen mode before, with and after the token tool, ${theme}`, async () => {
      book = await openToolBook({ mode: 'floating', width: 1100, height: 700, theme, bookOnly: true, page: 3 });
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-zen-${theme}-before.png` });
      await withTokens(book);
      await page.screenshot({ path: `__screenshots__/tools-zen-${theme}-with.png` });
      act(() => toolButton(book!).click());
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-zen-${theme}-after.png` });
    });
  }

  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    it(`in a build that extracts, reading and extracting, ${theme}`, async () => {
      book = await openToolBook({ mode: 'floating', width: 1100, height: 700, theme, page: 3, extracts: true });
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-extracting-${theme}-reading.png` });
      const extract = book.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.statblocks')}"]`);
      act(() => extract?.click());
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-extracting-${theme}-extract.png` });
    });
  }
});
