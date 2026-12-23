import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * What an import made, in the token panel: its title on the reader's bar's line, the book's tokens four to a row from
 * the panel's inset to its inset, and at the foot, at the same inset, Undo import first and Done last, where Import
 * stood; in a narrow panel the bar's Import gives its place to Done.
 */

const INSET = 12;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
});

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
const named = (root: ParentNode, text: string): Element => {
  const found = [...root.querySelectorAll('button')].find((each) => each.textContent === text);
  if (!found) throw new Error(`no ${text}`);
  return found;
};

async function imported(place: ToolBookPlace, count: number): Promise<ToolBook> {
  const opened = await openToolBook({ ...place, page: 3, theme: 'dark' });
  await settle();
  act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click());
  await settle(200);
  act(() => {
    for (let at = 0; at < count; at++) opened.job.tokens?.book.edit({ type: 'addToken', crop: { page: 2 + (at % 4), rect: [40 + (at % 5) * 60, 60, 160 + (at % 5) * 60, 180] }, name: `Token ${at + 1}` });
  });
  await settle();
  await act(async () => opened.job.tokens?.book.save());
  await settle();
  return opened;
}

describe('the token panel after an import', () => {
  for (const [name, place] of [['floating', { mode: 'floating', width: 1100, height: 700 }], ['full', { mode: 'full' }]] as const satisfies readonly (readonly [string, ToolBookPlace])[]) {
    it(`stands its result on the bar's line and at the panel's inset, its way on at the foot's end, ${name}`, async () => {
      book = await imported(place, 14);
      const end = box(one(book.host, '.asi-reader-end'));
      const title = box(one(book.host, '.asi-tokens-saved__title'));
      const pictures = [...book.host.querySelectorAll('.asi-tokens-saved__pictures > li')].map((each) => box(each));
      const firstRow = pictures.filter((each) => round(each[1]) === round(pictures[0]?.[1] ?? -1));
      const undo = box(named(book.host, t('undo.confirm')));
      const done = box(named(book.host, t('tokens.saved.done')));
      expect({
        onBarLine: round(title[1] - box(one(book.host, '.asi-reader-bar .btn'))[1]),
        pictures: pictures.length,
        perRow: firstRow.length,
        fromStart: round((firstRow[0]?.[0] ?? 0) - end[0]),
        fromEnd: round(end[2] - (firstRow.at(-1)?.[2] ?? 0)),
        undo: [round(undo[0] - end[0]), round(end[3] - undo[3])],
        done: [round(end[2] - done[2]), round(end[3] - done[3])],
        importInPanel: book.host.querySelector('.asi-reader-end .asi-book-bar__import') !== null,
      }).toEqual({ onBarLine: 0, pictures: 12, perRow: 4, fromStart: INSET, fromEnd: INSET, undo: [INSET, INSET], done: [INSET, INSET], importInPanel: false });
    });
  }

  it('gives the narrow bar\'s Import place to Done while the sheet is closed, and leaves the way on to the sheet\'s foot while it is open', async () => {
    book = await imported({ mode: 'floating', width: 480, height: 640, layout: 'single' }, 3);
    const bar = one(book.host, '.asi-reader-bar');
    const closed = [bar.querySelector('.asi-book-bar__import') !== null, [...bar.querySelectorAll('button')].some((each) => each.textContent === t('tokens.saved.done'))];
    act(() => book?.host.querySelector<HTMLButtonElement>('.asi-token-sheet-button')?.click());
    await settle();
    const open = [bar.querySelector('.asi-book-bar__import') !== null, [...bar.querySelectorAll('button')].some((each) => each.textContent === t('tokens.saved.done')), book.host.querySelector('.asi-token-side .asi-tokens-saved__done') !== null];
    expect({ closed, open }).toEqual({ closed: [false, true], open: [false, false, true] });
  });
});
