import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { compiledMupdf } from '../support/mupdfWasm';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * What stands in a docked sidebar is as far from the panel's edge above it as from the edge beside it: the left
 * sidebar's tabs from its top and its sides, the right sidebar's tabs, rows and foot from its sides, and its tabs from
 * the window buttons over them. The panel has one inset: the top row's tools and the window buttons stand as far from
 * its edges, the reader's bar as far under the top row, floating, over the whole view and narrow.
 */

const INSET = 12;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const one = (root: ParentNode, selector: string): Element => {
  const found = root.querySelector(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const round = (value: number): number => Math.round(value * 2) / 2;

describe('what stands in a docked sidebar', () => {
  it('is the same room from the panel\'s top as from its side, at the left', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark' });
    await settle();
    const side = box(one(book.host, '.asi-reader-side'));
    const tabs = box(one(book.host, '.asi-reader-side__tabs'));
    expect([tabs[1] - side[1], tabs[0] - side[0], side[2] - tabs[2]].map(round)).toEqual([INSET, INSET, INSET]);
  });

  it('is the same room from the panel\'s sides for the tabs, the rows and the foot at the right, and from the window buttons over the tabs', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark' });
    const { job, host } = book;
    await settle();
    act(() => host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click());
    await settle(200);
    act(() => job.tokens?.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Wight' }));
    await settle();
    const end = box(one(host, '.asi-reader-end'));
    const sides = (selector: string): number[] => {
      const part = box(one(host, selector));
      return [part[0] - end[0], end[2] - part[2]].map(round);
    };
    expect([sides('.asi-token-tabs .asi-segmented'), sides('.asi-token-row'), [round(box(one(host, '.asi-token-foot > :first-child'))[0] - end[0]), round(end[2] - box(one(host, '.asi-token-foot > :last-child'))[2])]]).toEqual([[INSET, INSET], [INSET, INSET], [INSET, INSET]]);
    await page.screenshot({ path: '__screenshots__/side-insets.png' });
    const buttons = [...document.querySelectorAll('.asi-panel__buttons button')].map((each) => box(each));
    expect(buttons.length).toBeGreaterThan(0);
    const lowest = Math.max(...buttons.map((each) => each[3]));
    expect(round(box(one(host, '.asi-token-tabs .asi-segmented'))[1] - lowest)).toBe(INSET);
  });

  for (const [name, place] of [['floating', { mode: 'floating', width: 1100, height: 700 }], ['full', { mode: 'full' }], ['narrow', { mode: 'floating', width: 480, height: 640, layout: 'single' }]] as const satisfies readonly (readonly [string, ToolBookPlace])[]) {
    it(`is the panel's one inset for the top row, the window buttons and the reader's bar, ${name}`, async () => {
      book = await openToolBook({ ...place, page: 3, theme: 'dark' });
      await settle();
      const frame = box(book.frame);
      const border = parseFloat(getComputedStyle(book.frame).borderTopWidth) || 0;
      const [left, top, right] = [frame[0] + border, frame[1] + border, frame[2] - border];
      const tools = box(one(book.host, '.asi-book-header .asi-reader-tools .btn'));
      const buttons = [...document.querySelectorAll('.asi-panel__buttons button')].map((each) => box(each));
      const bar = box(one(book.host, '.asi-reader-bar .btn'));
      const side = book.host.querySelector('.asi-reader-side__tabs');
      expect({
        tools: round(tools[1] - top),
        // The tools stand at the inset from the panel's side, or from the side panel's edge where it is docked.
        toolsSide: round(tools[0] - (side ? box(one(book.host, '.asi-reader-side'))[2] : left)),
        buttonsTop: buttons.map((each) => round(each[1] - top)),
        buttonsEnd: round(right - Math.max(...buttons.map((each) => each[2]))),
        barUnderTools: round(bar[1] - tools[3]),
        sideTabs: side ? round(box(side)[1] - top) : INSET,
      }).toEqual({ tools: INSET, toolsSide: INSET, buttonsTop: buttons.map(() => INSET), buttonsEnd: INSET, barUnderTools: INSET, sideTabs: INSET });
    });
  }
});
