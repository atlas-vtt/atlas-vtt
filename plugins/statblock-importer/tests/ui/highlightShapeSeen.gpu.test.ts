import { afterEach, beforeAll, describe, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/geometry/rect';
import type { HighlightColor } from '../../src/read/readerTypes';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * Highlights of every kind a GM makes, one in each colour, over the drawn text of a page on white and on a book's warm
 * paper, in a dark and a light theme, at about twice and four times the page's size (screenshots, for the eye: nothing
 * here is asserted). The region each picture shows is written beside it, to be cut out.
 */

/** A line of the page's text, `line` from the top of column `column`, in page points, from `x0` to `x1`. */
const line = (column: 0 | 1, at: number, x0?: number, x1?: number): Rect => {
  const [left, right] = column === 0 ? [52, 276] : [318, 540];
  return [x0 ?? left, 131.5 + 15 * at, x1 ?? right, 147 + 15 * at];
};

const HIGHLIGHTS: readonly (readonly [string, HighlightColor, readonly Rect[]])[] = [
  ['one line', 'yellow', [line(1, 0, 318, 470)]],
  ['six lines, the last short', 'blue', [0, 1, 2, 3, 4, 5].map((at) => line(0, at, undefined, at === 5 ? 150 : undefined))],
  ['the first line from mid-line', 'green', [line(0, 7, 160), line(0, 8), line(0, 9)]],
  ['a short middle line', 'pink', [line(1, 3), line(1, 4, 340, 470), line(1, 5)]],
  ['two columns', 'purple', [line(0, 12), line(0, 13), line(1, 12), line(1, 13)]],
];

/** The page region the pictures show: every highlight above, with a margin. */
const REGION: Rect = [40, 120, 552, 352];

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(2400, 1500);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('highlights of every kind (screenshots)', () => {
  for (const [paperName, paper] of [['white', '#ffffff'], ['warm', undefined]] as const) {
    for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
      it(`on ${paperName} paper, ${theme}`, async () => {
        const opened = await openToolBook({ mode: 'full', page: 4, layout: 'single', theme, ...(paper ? { paper } : {}) });
        book = opened;
        act(() => HIGHLIGHTS.forEach(([name, color, rects], at) => opened.job.reader.edit({ type: 'highlight', highlight: { id: `h${at}`, page: 4, rects, text: name, color, createdAt: at } })));
        await settle();
        const sheet = (): HTMLElement => opened.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]')!;
        const scale = (): number => (box(sheet())[2] - box(sheet())[0]) / PAGE.width;
        for (const times of [2, 4]) {
          for (let tries = 0; tries < 20 && scale() < times; tries++) {
            act(() => opened.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`)?.click());
            await settle(150);
          }
          await settle(800);
          // The region's top left at the view's top left.
          const view = opened.host.querySelector<HTMLElement>('.asi-book-spread');
          const [left, top] = box(sheet());
          const [viewLeft, viewTop] = view ? box(view) : [0, 0];
          if (view) {
            view.scrollLeft += left + REGION[0] * scale() - viewLeft - 8;
            view.scrollTop += top + REGION[1] * scale() - viewTop - 8;
          }
          await settle(800);
          const [x, y] = [box(sheet())[0] + REGION[0] * scale(), box(sheet())[1] + REGION[1] * scale()];
          const name = `highlights-${paperName}-${theme}-${times}x`;
          await page.screenshot({ path: `__screenshots__/${name}.png` });
          await commands.writeFile(`plugins/statblock-importer/tests/ui/__screenshots__/${name}.txt`, [x, y, (REGION[2] - REGION[0]) * scale(), (REGION[3] - REGION[1]) * scale(), scale()].map(Math.round).join(' '));
        }
      });
    }
  }
});
