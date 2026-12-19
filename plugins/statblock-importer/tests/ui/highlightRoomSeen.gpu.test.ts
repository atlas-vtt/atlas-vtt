import { afterEach, beforeAll, describe, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/geometry/rect';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A heading and four lines under it highlighted, their boxes as close to the letters as a PDF's often are, in a dark and
 * a light theme at about twice and four times the page's size; and a highlight's popover open (screenshots, for the
 * eye: nothing here is asserted). The region each picture shows is written beside it, to be cut out.
 */

/** The page's heading and the first four lines of its first column, the last ending mid-line, boxed as close as a font's height. */
const HEADING: Rect = [55, 70, 280, 103];
const LINES: readonly Rect[] = [0, 1, 2, 3].map((at): Rect => [55, 132.5 + 15 * at, at === 3 ? 170 : 275, 143 + 15 * at]);
const REGION: Rect = [40, 60, 300, 200];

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

describe('a heading and four lines highlighted (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    it(`at twice and four times the page's size, and its popover, ${theme}`, async () => {
      const opened = await openToolBook({ mode: 'full', page: 4, layout: 'single', theme });
      book = opened;
      act(() => {
        opened.job.reader.edit({ type: 'highlight', highlight: { id: 'heading', page: 4, rects: [HEADING], text: 'heading', color: 'purple', createdAt: 1 } });
        opened.job.reader.edit({ type: 'highlight', highlight: { id: 'lines', page: 4, rects: LINES, text: 'lines', color: 'purple', createdAt: 2 } });
      });
      await settle();
      const sheet = (): HTMLElement => opened.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]')!;
      const scale = (): number => (box(sheet())[2] - box(sheet())[0]) / PAGE.width;
      const shot = async (name: string, region: Rect): Promise<void> => {
        const [x, y] = [box(sheet())[0] + region[0] * scale(), box(sheet())[1] + region[1] * scale()];
        await page.screenshot({ path: `__screenshots__/${name}.png` });
        await commands.writeFile(`plugins/statblock-importer/tests/ui/__screenshots__/${name}.txt`, [x, y, (region[2] - region[0]) * scale(), (region[3] - region[1]) * scale()].map(Math.round).join(' '));
      };
      // Fitted, the highlight pressed: its popover open under it.
      const [left, top, right, bottom] = box(sheet());
      await userEvent.click(sheet(), { position: { x: (100 / PAGE.width) * (right - left), y: (137 / PAGE.height) * (bottom - top) } });
      await settle();
      await shot(`room-${theme}-popover`, [40, 120, 300, 230]);
      // Closed by a press on the page away from any highlight.
      await userEvent.click(sheet(), { position: { x: (400 / PAGE.width) * (right - left), y: (700 / PAGE.height) * (bottom - top) } });
      await settle();
      for (const times of [2, 4]) {
        for (let tries = 0; tries < 20 && scale() < times; tries++) {
          act(() => opened.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`)?.click());
          await settle(150);
        }
        await settle(800);
        const view = opened.host.querySelector<HTMLElement>('.asi-book-spread');
        const [viewLeft, viewTop] = view ? box(view) : [0, 0];
        if (view) {
          view.scrollLeft += box(sheet())[0] + REGION[0] * scale() - viewLeft - 8;
          view.scrollTop += box(sheet())[1] + REGION[1] * scale() - viewTop - 8;
        }
        await settle(800);
        await shot(`room-${theme}-${times}x`, REGION);
      }
    });
  }
});
