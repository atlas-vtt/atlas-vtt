import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { screenNow, seenIn, textBox, type Box } from '../support/contrast';
import { force, stageStyles } from '../support/kitStage';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { screenStage, type ScreenStage } from '../support/screenStage';
import { standInHandout } from '../support/standInHandout';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { compiledMupdf } from '../support/mupdfWasm';

/**
 * The book reader's cheat sheet (`?` button + `?` key) and `H` shortcut for the handout tool in a real browser:
 * top-row button placement beside window buttons across wide/narrow/full/Zen, sheet open/close (button, `?`, Escape,
 * backdrop click, close button), key isolation and focus return, one sheet per window, `H` toggling and dismissing
 * handouts in floating/Zen/DM screen, and dark/light contrast.
 */

const books: ToolBook[] = [];
let dmStage: ScreenStage | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  stageStyles();
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  for (const opened of books.splice(0)) await opened.unmount();
  await dmStage?.dispose();
  dmStage = null;
});

const settle = (ms = 320): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};

/** Dispatches a key into `opened.keys` as Obsidian's scope delivers it, falling back to a DOM keydown. */
function pressInBook(opened: ToolBook, key: string, opts: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; target?: Element } = {}): boolean {
  const target = opts.target ?? opened.host.querySelector('.asi-book-spread') ?? opened.host;
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts });
  Object.defineProperty(event, 'target', { configurable: true, value: target });
  let used = false;
  act(() => {
    if (key === '?') used = opened.keys.help(event);
    else if (key.toLowerCase() === 'h') used = opened.keys.handout(event);
    else if (key === 'Escape') used = opened.escape();
    else if (key === 'ArrowRight') used = opened.keys.step(1, event);
    else if (key === ' ') used = opened.keys.turn(1, event);
    if (!used) target.dispatchEvent(event);
  });
  return used || event.defaultPrevented;
}

describe('the ? cheat sheet button in the top row', () => {
  for (const [name, place] of [
    ['wide', { mode: 'floating', width: 1100, height: 700 }],
    ['narrow', { mode: 'floating', width: 480, height: 640, layout: 'single' }],
    ['full', { mode: 'full' }],
  ] as const) {
    it(`sits beside the window buttons with Close in the outer corner and no focus ring, ${name}`, async () => {
      const opened = await openToolBook({ ...place, page: 3, theme: 'dark' });
      books.push(opened);
      await settle();
      const help = opened.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`);
      const panelButtons = [...opened.frame.querySelectorAll<HTMLButtonElement>('.asi-panel__buttons button')];
      if (!help || panelButtons.length < 3) throw new Error('missing top-row buttons');
      const helpBox = box(help);
      const firstPanel = box(panelButtons[0]!);
      const closeBox = box(panelButtons.at(-1)!);
      // Help sits immediately left of Stash, aligned on the same top-row line, with Close in the outer corner.
      expect(Math.round(firstPanel[0] - helpBox[2])).toBe(4);
      expect(Math.abs(helpBox[1] - firstPanel[1])).toBeLessThanOrEqual(1);
      expect(closeBox[2]).toBeGreaterThan(firstPanel[2]);
      expect(document.elementFromPoint((helpBox[0] + helpBox[2]) / 2, (helpBox[1] + helpBox[3]) / 2)).toBe(help);
      force(help, 'focus');
      const focused = getComputedStyle(help);
      expect([focused.outlineStyle, focused.boxShadow]).toEqual(['none', 'none']);
      force(help, null);
      if (name === 'wide' || name === 'narrow') {
        await page.screenshot({ path: `__screenshots__/cheat-sheet-button-${name}.png` });
      }
    });
  }

  it('is hidden in Zen mode', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, bookOnly: true });
    books.push(opened);
    await settle();
    expect(opened.host.querySelector(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)).toBeNull();
  });
});

describe('the cheat sheet modal and keyboard behaviour', () => {
  it('opens from button or ?, blocks page turns while open, closes on ?, Escape, close button or backdrop click, and returns focus to the book', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark' });
    books.push(opened);
    await settle();
    const helpBtn = opened.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)!;
    const pageNow = (): number => opened.job.reader.store.getState().page;

    // Open via button, verify keys turn no page while open, close via ?
    act(() => helpBtn.click());
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).not.toBeNull();
    const before = pageNow();
    expect([pressInBook(opened, 'ArrowRight'), pressInBook(opened, ' '), pressInBook(opened, 'h')]).toEqual([false, false, false]);
    expect(pageNow()).toBe(before);

    expect(pressInBook(opened, '?', { shiftKey: true })).toBe(true);
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).toBeNull();
    expect(opened.host.contains(document.activeElement)).toBe(true);
    expect(pressInBook(opened, 'ArrowRight')).toBe(true);
    await settle(150);
    expect(pageNow()).toBeGreaterThan(before);

    // Open via ?, close via Escape
    expect(pressInBook(opened, '?', { shiftKey: true })).toBe(true);
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).not.toBeNull();
    expect(pressInBook(opened, 'Escape')).toBe(true);
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).toBeNull();

    // Open via ?, close via backdrop click
    expect(pressInBook(opened, '?', { shiftKey: true })).toBe(true);
    await settle();
    const backdrop = opened.host.querySelector<HTMLElement>('.asi-dialog-layer')!;
    act(() => backdrop.click());
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).toBeNull();

    // Open via ?, close via CloseButton
    expect(pressInBook(opened, '?', { shiftKey: true })).toBe(true);
    await settle();
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-cheat-sheet [aria-label="${t('book.cheatSheet.close')}"]`)?.click());
    await settle();
    expect(opened.host.querySelector('.asi-cheat-sheet')).toBeNull();
  });

  it('keeps at most one cheat sheet open per window across two open books', async () => {
    const first = await openToolBook({ mode: 'floating', width: 640, height: 600, page: 1 });
    const second = await openToolBook({ mode: 'floating', width: 640, height: 600, page: 3 });
    books.push(first, second);
    await settle();

    act(() => first.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)?.click());
    await settle();
    expect([first.host.querySelector('.asi-cheat-sheet') !== null, second.host.querySelector('.asi-cheat-sheet') !== null]).toEqual([true, false]);

    act(() => second.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)?.click());
    await settle();
    expect([first.host.querySelector('.asi-cheat-sheet') !== null, second.host.querySelector('.asi-cheat-sheet') !== null]).toEqual([false, true]);
  });

  it('lists W, M, D, L, B and plain F, each with its keycap seen in its section', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    books.push(opened);
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)?.click());
    await settle();
    const rowOf = (label: string): [string, string] | null => {
      const row = [...opened.host.querySelectorAll('.asi-cheat-sheet__row')].find((each) => each.querySelector('dt')?.textContent === label);
      const scrolled = row?.closest<HTMLElement>('.asi-cheat-sheet__section');
      scrolled?.scrollIntoView({ block: 'nearest' });
      const cap = row?.querySelector('.asi-cheat-sheet__cap');
      const seen = cap ? document.elementFromPoint((boxOf(cap).left + boxOf(cap).right) / 2, (boxOf(cap).top + boxOf(cap).bottom) / 2) : null;
      return row && seen && cap?.contains(seen) ? [row.closest('section')?.querySelector('h3')?.textContent ?? '', cap.textContent ?? ''] : null;
    };
    expect(([t('book.keys.close'), t('book.keys.stash'), t('book.keys.duplicate'), t('book.keys.copyLink'), t('book.keys.bookmark'), t('book.keys.findPage')]).map(rowOf)).toEqual([
      [t('book.keys.group.window'), 'W'], [t('book.keys.group.window'), 'M'], [t('book.keys.group.window'), 'D'], [t('book.keys.group.marks'), 'L'], [t('book.keys.group.marks'), 'B'], [t('book.keys.group.search'), 'F'],
    ]);
    await page.screenshot({ path: '__screenshots__/cheat-sheet-letters.png' });
  });

  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    it(`meets >= 4.5:1 contrast on headings, rows, keycaps, gestures and footer in ${theme} theme`, async () => {
      const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme });
      books.push(opened);
      await settle();
      act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-book-header [aria-label="${t('book.cheatSheet.title')}"]`)?.click());
      await settle(400);
      await page.screenshot({ path: `__screenshots__/cheat-sheet-${theme}.png` });
      const sheet = opened.host.querySelector<HTMLElement>('.asi-cheat-sheet')!;
      const scr = await screenNow();
      const heading = sheet.querySelector<HTMLElement>('.asi-cheat-sheet__section h3')!;
      const label = sheet.querySelector<HTMLElement>('.asi-cheat-sheet__row dt')!;
      const cap = sheet.querySelector<HTMLElement>('.asi-cheat-sheet__cap')!;
      const gesture = sheet.querySelector<HTMLElement>('.asi-cheat-sheet__gesture')!;
      const footer = sheet.querySelector<HTMLElement>('.asi-cheat-sheet__intro')!;
      for (const el of [heading, label, cap, gesture, footer]) {
        expect(seenIn(scr, textBox(el)).ratio, `${theme} ${el.className || el.tagName}`).toBeGreaterThanOrEqual(4.5);
      }
      // Every section heading is in sentence case (not uppercase-transformed).
      expect(getComputedStyle(heading).textTransform).toBe('none');
      const sheetBox = boxOf(sheet);
      // 1040px content width + 1.5px border on each side, matching Atlas's `.atlas-cheat-sheet`.
      expect(sheetBox.right - sheetBox.left).toBeLessThanOrEqual(1044);
    });
  }
});

describe('the H shortcut for the handout tool', () => {
  it('toggles Create handout, dismisses a shown handout, leaves Zen mode, and ignores text fields and modifiers', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, bookOnly: true });
    books.push(opened);
    await settle();
    const shell = opened.host.querySelector<HTMLElement>('.asi-book-shell')!;
    expect(shell.hasAttribute('data-book-only')).toBe(true);

    // Pressing H in Zen mode leaves Zen mode and turns Create handout on
    expect(pressInBook(opened, 'h')).toBe(true);
    await settle(150);
    expect([shell.hasAttribute('data-book-only'), opened.host.querySelector('.asi-show-layer') !== null]).toEqual([false, true]);
    expect(opened.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)?.getAttribute('aria-pressed')).toBe('true');

    // Pressing H again turns it off and restores Zen mode
    expect(pressInBook(opened, 'h')).toBe(true);
    await settle(150);
    expect([shell.hasAttribute('data-book-only'), opened.host.querySelector('.asi-show-layer')]).toEqual([true, null]);

    // While a handout is shown to players, H dismisses it
    act(() => opened.handout.set(true));
    await settle(150);
    expect(opened.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`)).not.toBeNull();
    expect(pressInBook(opened, 'h')).toBe(true);
    await settle(150);
    expect(opened.handout.shown()).toBe(false);

    // Ignored with Ctrl / Alt / Meta
    expect(pressInBook(opened, 'h', { ctrlKey: true })).toBe(false);
    expect(pressInBook(opened, 'h', { altKey: true })).toBe(false);
    expect(pressInBook(opened, 'h', { metaKey: true })).toBe(false);
    expect(opened.host.querySelector('.asi-show-layer')).toBeNull();

    // Ignored while typing in the search field
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-book-find button`)?.click());
    await settle(150);
    const searchInput = opened.host.querySelector<HTMLInputElement>('.asi-book-find input')!;
    expect(pressInBook(opened, 'h', { target: searchInput })).toBe(false);
    expect(opened.host.querySelector('.asi-show-layer')).toBeNull();
  });

  it('works in the DM screen for both H (handout) and ? (cheat sheet)', async () => {
    const handouts = standInHandout();
    dmStage = await screenStage(undefined, {
      showImage: async () => {
        handouts.set(true);
        return true;
      },
      handout: { shown: handouts.shown, subscribe: handouts.subscribe, takeBack: () => handouts.set(false) },
    });
    const { host } = dmStage.pane(900, 700);
    let remove: () => void = () => undefined;
    act(() => {
      remove = dmStage!.screens.show(dmStage!.sha256, host);
    });
    await settle(500);
    const spread = host.querySelector<HTMLElement>('.asi-book-spread')!;
    act(() => spread.focus());

    // ? opens and closes the cheat sheet in the DM screen box
    act(() => void spread.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true })));
    await settle(250);
    expect(host.querySelector('.asi-cheat-sheet')).not.toBeNull();
    expect(host.querySelector('.asi-cheat-sheet')?.getAttribute('aria-modal')).toBe('false');
    act(() => void host.querySelector('.asi-cheat-sheet')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await settle(250);
    expect(host.querySelector('.asi-cheat-sheet')).toBeNull();

    // H toggles handout layer on/off and dismisses a shown handout in the DM screen box
    act(() => void spread.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true })));
    await settle(200);
    expect(host.querySelector('.asi-show-layer')).not.toBeNull();
    act(() => void spread.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true })));
    await settle(200);
    expect(host.querySelector('.asi-show-layer')).toBeNull();

    act(() => handouts.set(true));
    await settle(100);
    act(() => void spread.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true })));
    await settle(150);
    expect(handouts.shown()).toBe(false);

    act(() => remove());
  });
});
