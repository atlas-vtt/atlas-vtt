import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The token tool in a floating panel too narrow for the side panel beside the pages (534 px): the count and Import in
 * the bar from the moment the tool is on, and the list a sheet over the pages whose every control takes the press
 * that lands on it, as the browser's hit testing finds it; a press beside the sheet closes it and makes no token.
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

/** What a press at the middle of `control` lands on, by the browser's hit testing. */
function pressedAt(control: Element): Element | null {
  const [left, top, right, bottom] = box(control);
  return document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
}

/** The controls a press at their middle does not reach, named by their class or label. */
function unreached(controls: readonly Element[]): string[] {
  return controls.filter((control) => {
    const hit = pressedAt(control);
    return !hit || !(hit === control || control.contains(hit));
  }).map((control) => `${control.className || control.tagName} ${control.getAttribute('aria-label') ?? control.textContent ?? ''}`);
}

const tokensTool = (opened: ToolBook): HTMLButtonElement => element<HTMLButtonElement>(opened.host, `.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`);

describe('the token tool in a narrow floating panel', () => {
  for (const width of [534, 700]) {
    it(`says in the top row how many tokens there are and offers Import from the start, moving no page as it comes, ${width} px`, async () => {
      book = await openToolBook({ mode: 'floating', width, height: 640, layout: 'single', page: 3 });
      await settle();
      const pages = [...book.host.querySelectorAll('.asi-reader-page')].map((each) => box(each));
      act(() => tokensTool(book!).click());
      await settle();
      const bar = element(book.host, '.asi-book-header');
      expect([element(bar, '.asi-token-count').textContent, book.host.querySelector('.asi-token-side')]).toEqual([t('tokens.count', { count: 0 }), null]);
      expect([...book.host.querySelectorAll('.asi-reader-page')].map((each) => box(each))).toEqual(pages);
      act(() => book?.job.tokens?.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' }));
      await settle(100);
      expect([element(bar, '.asi-token-count').textContent, unreached([...bar.querySelectorAll('.asi-book-bar__import button')])]).toEqual([t('tokens.count', { count: 1 }), []]);
    });
  }

  it('lays its list over the pages as a sheet whose every control takes its press, and a press beside it closes it and makes no token', async () => {
    book = await openToolBook({ mode: 'floating', width: 534, height: 640, layout: 'single', page: 3 });
    await settle();
    act(() => tokensTool(book!).click());
    await settle(100);
    const work = book.job.tokens;
    if (!work) throw new Error('no token work');
    act(() => {
      work.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' });
      work.book.edit({ type: 'addToken', crop: { page: 3, rect: [300, 400, 420, 520] }, name: 'Mire Hag' });
    });
    act(() => element<HTMLButtonElement>(book!.host, `[aria-label="${t('reader.side.tokensShow')}"]`).click());
    await settle();
    const sheet = element(book.host, '.asi-token-side');
    const controls = [...sheet.querySelectorAll('[role="radio"], .asi-token-row input, .asi-token-row__remove')];
    expect(controls.length).toBe(6);
    expect(unreached(controls)).toEqual([]);

    // The list's empty part is the sheet's: a drag there makes no token on the page under it.
    const [left, , right, bottom] = box(sheet);
    const empty = document.elementFromPoint((left + right) / 2, bottom - 40);
    expect(sheet.contains(empty)).toBe(true);

    // A press beside the sheet, over the page, closes it and draws nothing.
    const spread = box(element(book.host, '.asi-reader__spread'));
    const beside = document.elementFromPoint(spread[2] - 30, (spread[1] + spread[3]) / 2);
    expect(beside?.classList.contains('asi-reader__scrim')).toBe(true);
    act(() => {
      beside?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: spread[2] - 30, clientY: (spread[1] + spread[3]) / 2 }));
      beside?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: spread[2] - 30, clientY: (spread[1] + spread[3]) / 2 }));
    });
    await settle(100);
    expect([book.host.querySelector('.asi-token-side'), work.store.getState().draft?.tokens.length]).toEqual([null, 2]);
  });

  it('says in the top row what an import made while the sheet is closed, with the way to take it back, and the count again once the sheet says it', async () => {
    book = await openToolBook({ mode: 'floating', width: 534, height: 640, layout: 'single', page: 3 });
    await settle();
    act(() => tokensTool(book!).click());
    await settle(100);
    const work = book.job.tokens;
    if (!work) throw new Error('no token work');
    act(() => work.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' }));
    await act(async () => work.book.save());
    await settle();
    const bar = element(book.host, '.asi-book-header');
    const undo = element<HTMLButtonElement>(bar, '.asi-token-undo');
    expect([book.host.querySelector('.asi-token-side'), element(bar, '.asi-token-count').textContent, undo.textContent]).toEqual([null, t('book.saved.tokensTitle', { count: 1 }), t('undo.confirm')]);
    expect(unreached([undo])).toEqual([]);
    act(() => undo.click());
    await settle();
    expect(document.querySelector('.asi-scan-undo')).not.toBeNull();
    act(() => element<HTMLButtonElement>(document.body, '.asi-scan-undo .btn--outline').click());
    await settle();
    act(() => element<HTMLButtonElement>(book!.host, `[aria-label="${t('reader.side.tokensShow')}"]`).click());
    await settle();
    expect([element(bar, '.asi-token-count').textContent, bar.querySelector('.asi-token-undo')]).toEqual([t('tokens.count', { count: 1 }), null]);
  });

  it('keeps the ways on after an import within reach in the sheet: back to the list and the import taken back', async () => {
    book = await openToolBook({ mode: 'floating', width: 534, height: 640, layout: 'single', page: 3 });
    await settle();
    act(() => tokensTool(book!).click());
    await settle(100);
    const work = book.job.tokens;
    if (!work) throw new Error('no token work');
    act(() => work.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' }));
    await act(async () => work.book.save());
    await settle();
    act(() => element<HTMLButtonElement>(book!.host, `[aria-label="${t('reader.side.tokensShow')}"]`).click());
    await settle();
    const sheet = element(book.host, '.asi-token-side');
    const buttons = [...sheet.querySelectorAll('button')].filter((each) => [t('book.saved.back'), t('undo.confirm')].includes(each.textContent ?? ''));
    expect([work.store.getState().step, buttons.length]).toEqual(['saved', 2]);
    expect(unreached(buttons)).toEqual([]);
  });
});
