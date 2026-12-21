import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box, type Box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * The way back after a jump lies over no other control of the reader's bar, in a wide and a narrow floating panel and
 * over the whole view, in Zen mode, the token tool off and on, the jump made before the tool is on and while it is.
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

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

const shown = (each: Element): boolean => each.getBoundingClientRect().width > 0 && each.checkVisibility({ visibilityProperty: true, opacityProperty: true });
const overlap = (a: Box, b: Box): boolean => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.5 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5;

/** The bar's other controls the way back's button lies over, by their labels. */
function covered(opened: ToolBook): string[] {
  const bar = element(opened.host, '.asi-reader-bar');
  const back = element(bar, '.asi-reader-bar__back');
  const controls = [...bar.querySelectorAll<HTMLElement>('button, input, .asi-book-find, .asi-token-count')].filter((each) => each !== back && !back.contains(each) && shown(each));
  return controls.filter((each) => overlap(box(back), box(each))).map((each) => each.getAttribute('aria-label') ?? each.className);
}

/** A jump to the ninth page by the page field, which the way back keeps. */
async function jump(opened: ToolBook): Promise<void> {
  await userEvent.click(element(opened.host, 'button.asi-book-bar__where'));
  await userEvent.keyboard('9{Enter}');
  await settle();
}

async function toolOn(opened: ToolBook): Promise<void> {
  act(() => element<HTMLButtonElement>(opened.host, `.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`).click());
  await settle(600);
}

const PLACES: readonly [string, ToolBookPlace][] = [
  ['floating wide', { mode: 'floating', width: 1100, height: 700, page: 3 }],
  ['floating narrow', { mode: 'floating', width: 640, height: 700, page: 3 }],
  ['full', { mode: 'full', page: 3 }],
  ['in Zen mode', { mode: 'floating', width: 1100, height: 700, page: 3, bookOnly: true }],
];

describe('the way back in the reader\'s bar', () => {
  for (const [name, place] of PLACES) {
    it(`lies over no other control, ${name}, the token tool off and on`, async () => {
      book = await openToolBook(place);
      await settle();
      await jump(book);
      const off = [book.job.reader.store.getState().page, covered(book)];
      await toolOn(book);
      const on = [element(book.host, '.asi-book-shell').getAttribute('data-tool'), covered(book)];
      expect([off, on]).toEqual([[8, []], ['tokens', []]]);
    });
  }

  for (const width of [1100, 640]) {
    it(`comes over no other control with the token tool on, floating ${width} px`, async () => {
      book = await openToolBook({ mode: 'floating', width, height: 700, page: 3 });
      await settle();
      await toolOn(book);
      await jump(book);
      expect([book.job.reader.store.getState().page, covered(book)]).toEqual([8, []]);
    });
  }
});
