import { afterEach, beforeAll, describe, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openToolBook, type Theme, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * A book in its panel as the importer's stylesheet lays it out, read and with its tools on, at the sizes and in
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
  ['1100', { mode: 'floating', width: 1100, height: 700 }],
  ['704', { mode: 'floating', width: 704, height: 700 }],
  ['534', { mode: 'floating', width: 534, height: 640, layout: 'single' }],
  ['480', { mode: 'floating', width: 480, height: 640, layout: 'single' }],
  ['full', { mode: 'full' }],
];

const click = (opened: ToolBook, selector: string): void => act(() => opened.host.querySelector<HTMLButtonElement>(selector)?.click());

describe('a book read and with its tools on (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    for (const [name, place] of PLACES) {
      it(`${name}, ${theme}`, async () => {
        const opened = await openToolBook({ ...place, theme, page: 3 });
        book = opened;
        const shot = async (state: string): Promise<void> => {
          await settle();
          await page.screenshot({ path: `__screenshots__/tools-${name}-${theme}-${state}.png` });
        };
        await shot('reading');
        await withTokens(opened);
        await shot('tokens');
        // A narrow panel's token panel is a sheet from its own button; a wide one stands beside the side panel, which closes.
        const sheet = opened.host.querySelector('.asi-token-sheet-button') ? '.asi-token-sheet-button' : null;
        click(opened, sheet ?? `.asi-reader-bar [aria-label="${t('reader.side.hide')}"]`);
        await shot(sheet ? 'tokens-sheet' : 'tokens-side-closed');
        click(opened, sheet ?? `.asi-reader-bar [aria-label="${t('reader.side.show')}"]`);
        await settle();
        await act(async () => opened.job.tokens?.book.save());
        await shot('imported');
        if (sheet) {
          click(opened, sheet);
          await shot('imported-sheet');
        }
        click(opened, `.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`);
        await shot('show');
      });
    }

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
    it(`two pages chosen in a floating panel too narrow for them, before and after it widened, ${theme}`, async () => {
      book = await openToolBook({ mode: 'floating', width: 700, height: 640, theme, page: 3 });
      await settle();
      await page.screenshot({ path: `__screenshots__/tools-two-pages-${theme}-before.png` });
      click(book, `.asi-reader-bar [aria-label="${t('book.layout.spread')}"]`);
      await settle(900);
      await page.screenshot({ path: `__screenshots__/tools-two-pages-${theme}-after.png` });
    });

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
