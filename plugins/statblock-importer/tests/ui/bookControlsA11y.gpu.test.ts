import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RotateCcw } from 'lucide-react';
import '../../styles/importer.scss';
import '../../src/ui/common/primitives';
import { t } from '../../src/i18n';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { Dialog } from '../../src/ui/common/Dialog';
import { Button, Select } from '../../src/ui/common/primitives';
import { contrast, screenNow, seenIn, textBox, type Box } from '../support/contrast';
import { force, stageStyles } from '../support/kitStage';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * Pixel and geometry checks for the book window's controls under Obsidian's default dark and light themes:
 * active tools and sheet toggles, the handout confirm button on a dimmed page, placeholders, error text,
 * select chevron, highlight swatches, hit target sizes, dialog input sizing, and zero focus rings.
 */

const OBSIDIAN = `
body { --font-ui-smaller: 12px; --font-ui-small: 13px; --font-ui-medium: 15px; --font-ui-large: 20px; --font-normal: 400; --font-medium: 500; --font-semibold: 600; --input-height: 30px; --input-radius: 5px; --button-radius: var(--input-radius); --input-font-weight: var(--font-normal); --line-height-normal: 1.5; --line-height-tight: 1.3; --corner-shape: round; --radius-m: 8px; --radius-l: 12px; --size-4-1: 4px; --size-4-3: 12px; --font-interface: sans-serif; --accent-h: 258; --accent-s: 88%; --accent-l: 66%; --background-primary: var(--color-base-00); --background-primary-alt: var(--color-base-10); --background-secondary: var(--color-base-20); --background-modifier-hover: color-mix(in oklch, var(--mono-100) 6.7%, transparent); --background-modifier-active-hover: color-mix(in oklch, var(--interactive-accent) 10%, transparent); --background-modifier-border: var(--color-base-30); --background-modifier-border-hover: var(--color-base-35); --background-modifier-border-focus: var(--color-base-40); --background-modifier-error: var(--color-red); --background-modifier-error-hover: var(--color-red); --background-modifier-form-field: var(--color-base-00); --divider-color: var(--background-modifier-border); --text-normal: var(--color-base-100); --text-muted: var(--color-base-70); --text-faint: var(--color-base-50); --text-on-accent: white; --text-error: var(--color-red); --text-accent: var(--color-accent); --interactive-normal: var(--color-base-00); --interactive-hover: var(--color-base-10); --interactive-accent: var(--color-accent-1); --interactive-accent-hover: var(--color-accent-2); font-family: var(--font-interface); font-size: 13px; }
.theme-light { color-scheme: light; --mono-0: white; --mono-100: black; --mono-rgb-0: 255, 255, 255; --mono-rgb-100: 0, 0, 0; --color-red: #e93147; --color-base-00: #ffffff; --color-base-10: #fafafa; --color-base-20: #f6f6f6; --color-base-30: #e4e4e4; --color-base-35: #dadada; --color-base-40: #bdbdbd; --color-base-50: #ababab; --color-base-70: #5c5c5c; --color-base-100: #222222; --color-accent: hsl(var(--accent-h), var(--accent-s), var(--accent-l)); --color-accent-1: hsl(calc(var(--accent-h) - 1), calc(var(--accent-s) * 1.01), calc(var(--accent-l) * 1.075)); --color-accent-2: hsl(calc(var(--accent-h) - 3), calc(var(--accent-s) * 1.02), calc(var(--accent-l) * 1.15)); --shadow-s: 0px 1px 2px rgba(0, 0, 0, .028), 0px 3.4px 6.7px rgba(0, 0, 0, .042), 0px 15px 30px rgba(0, 0, 0, .07); --shadow-l: 0px 1.8px 7.3px rgba(0, 0, 0, .071), 0px 6.3px 24.7px rgba(0, 0, 0, .112), 0px 15px 30px rgba(0, 0, 0, .1); }
.theme-dark { color-scheme: dark; --mono-0: black; --mono-100: white; --mono-rgb-0: 0, 0, 0; --mono-rgb-100: 255, 255, 255; --color-red: #fb464c; --color-base-00: #1c1c1c; --color-base-10: #232323; --color-base-20: #282828; --color-base-25: #2e2e2e; --color-base-30: #333333; --color-base-35: #3f3f3f; --color-base-40: #555555; --color-base-50: #666666; --color-base-70: #b3b3b3; --color-base-100: #dadada; --color-accent: hsl(var(--accent-h), var(--accent-s), var(--accent-l)); --color-accent-1: hsl(calc(var(--accent-h) - 3), calc(var(--accent-s) * 1.02), calc(var(--accent-l) * 1.15)); --color-accent-2: hsl(calc(var(--accent-h) - 5), calc(var(--accent-s) * 1.05), calc(var(--accent-l) * 1.29)); --background-modifier-form-field: var(--color-base-25); --interactive-normal: var(--color-base-30); --interactive-hover: var(--color-base-35); --text-accent: var(--color-accent-1); --interactive-accent: var(--color-accent); --interactive-accent-hover: var(--color-accent-1); --shadow-s: 0px 1px 2px rgba(0, 0, 0, .121), 0px 3.4px 6.7px rgba(0, 0, 0, .179), 0px 15px 30px rgba(0, 0, 0, .3); --shadow-l: 0px 1.8px 7.3px rgba(0, 0, 0, .071), 0px 6.3px 24.7px rgba(0, 0, 0, .112), 0px 30px 90px rgba(0, 0, 0, .2); }
`;

const OUTLINE: readonly OutlineEntry[] = [
  { title: 'Chapter One', page: 0, top: null, children: [] },
  { title: 'Chapter Two', page: 3, top: null, children: [{ title: 'Crypt of the Wight', page: 4, top: null, children: [] }] },
];

const settle = (ms = 240): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};
const fillAt = (screen: Awaited<ReturnType<typeof screenNow>>, el: Element): readonly [number, number, number] => {
  const b = boxOf(el);
  return seenIn(screen, { left: b.left + 4, right: b.left + 8, top: b.top + 4, bottom: b.bottom - 4 }).ground;
};
const isNeutral = ([r, g, b]: readonly [number, number, number]): boolean => Math.max(r, g, b) - Math.min(r, g, b) <= 8;

let book: ToolBook | null = null;
const cleanups: (() => void)[] = [];

beforeAll(async () => {
  await page.viewport(1280, 800);
  stageStyles();
  document.head.append(Object.assign(document.createElement('style'), { id: 'a11y-obs-vars', textContent: OBSIDIAN }));
});

afterEach(async () => {
  for (const fn of cleanups.splice(0)) fn();
  await book?.unmount();
  book = null;
});

function setTheme(theme: 'dark' | 'light'): void {
  document.body.className = theme === 'dark' ? 'theme-dark' : 'theme-light';
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58);';
}

function dragShow(opened: ToolBook): void {
  const sheet = opened.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="3"]')!;
  const layer = opened.host.querySelector<HTMLElement>('.asi-show-layer')!;
  const b = boxOf(sheet);
  const pt = (x: number, y: number): [number, number] => [b.left + (x / PAGE.width) * (b.right - b.left), b.top + (y / PAGE.height) * (b.bottom - b.top)];
  const [x0, y0] = pt(40, 60);
  const [x1, y1] = pt(260, 200);
  act(() => {
    layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x0, clientY: y0 }));
    layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x1, clientY: y1 }));
    layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: x1, clientY: y1 }));
  });
}

describe.each<'dark' | 'light'>(['dark', 'light'])('book window controls accessibility, %s', (theme) => {
  it('gives active tools, dismiss-handout and compact sheet toggles >= 3:1 neutral state contrast and shows confirm press on the dimmed page', async () => {
    setTheme(theme);
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme, outline: OUTLINE });
    book = opened;
    opened.frame.closest<HTMLElement>('.asi-panel-layer')!.style.cssText = 'position: fixed; inset: 0;';
    await settle();

    const header = opened.host.querySelector<HTMLElement>('.asi-book-header')!;
    const sideBtn = opened.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.side.hide')}"]`)!;
    expect([sideBtn.getAttribute('aria-expanded'), sideBtn.getAttribute('aria-pressed')]).toEqual(['true', null]);

    const showBtn = opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)!;
    act(() => showBtn.click());
    await settle();

    const scr = await screenNow();
    const barBg = seenIn(scr, { left: boxOf(header).left + 120, right: boxOf(header).left + 180, top: boxOf(header).top + 4, bottom: boxOf(header).bottom - 4 }).ground;
    const onFill = fillAt(scr, showBtn);
    expect(contrast(onFill, barBg)).toBeGreaterThanOrEqual(3);
    expect(isNeutral(onFill)).toBe(true);
    expect(seenIn(scr, boxOf(showBtn.querySelector('svg')!)).ratio).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fillAt(scr, sideBtn), barBg)).toBeLessThan(1.05);

    force(showBtn, 'hover');
    await settle(200);
    const hFill = fillAt(await screenNow(), showBtn);
    expect(contrast(hFill, onFill)).toBeGreaterThanOrEqual(1.15);
    force(showBtn, 'active');
    await settle(200);
    const pFill = fillAt(await screenNow(), showBtn);
    expect(contrast(pFill, onFill)).toBeGreaterThanOrEqual(1.05);
    force(showBtn, null);

    // Confirm button on dimmed page: rest, hover, press
    Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
    dragShow(opened);
    await settle(260);
    const confirm = opened.host.querySelector<HTMLButtonElement>('.asi-show-area__show')!;
    const cb = boxOf(confirm);
    const cScr = await screenNow();
    const dimBg = seenIn(cScr, { left: cb.right + 16, right: cb.right + 48, top: cb.top + 4, bottom: cb.bottom - 4 }).ground;
    const cRest = fillAt(cScr, confirm);
    expect(contrast(cRest, dimBg)).toBeGreaterThanOrEqual(3);
    expect(seenIn(cScr, textBox(confirm)).ratio).toBeGreaterThanOrEqual(4.5);
    force(confirm, 'hover');
    await settle(200);
    const cHover = fillAt(await screenNow(), confirm);
    force(confirm, 'active');
    await settle(200);
    const cPress = fillAt(await screenNow(), confirm);
    force(confirm, null);
    expect(contrast(cPress, cRest)).toBeGreaterThanOrEqual(1.2);
    expect(contrast(cPress, cHover)).toBeGreaterThanOrEqual(1.15);

    // Dismiss handout (`data-on`) wears the same >= 3:1 neutral fill
    act(() => opened.handout.set(true));
    await settle(240);
    const dismiss = opened.host.querySelector<HTMLButtonElement>('.asi-reader-tools [data-on]')!;
    const dScr = await screenNow();
    const dFill = fillAt(dScr, dismiss);
    expect(contrast(dFill, barBg)).toBeGreaterThanOrEqual(3);
    expect(isNeutral(dFill)).toBe(true);
    expect(seenIn(dScr, boxOf(dismiss.querySelector('svg')!)).ratio).toBeGreaterThanOrEqual(4.5);

    // Compact mode token sheet toggle (`aria-expanded="true"`)
    await book.unmount();
    const compact = await openToolBook({ mode: 'floating', width: 534, height: 640, page: 3, layout: 'single', theme, outline: OUTLINE });
    book = compact;
    compact.frame.closest<HTMLElement>('.asi-panel-layer')!.style.cssText = 'position: fixed; inset: 0;';
    await settle();
    act(() => compact.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)!.click());
    await settle();
    const sheetBtn = compact.host.querySelector<HTMLButtonElement>('.asi-token-sheet-button')!;
    expect(sheetBtn.getAttribute('aria-expanded')).toBe('false');
    act(() => sheetBtn.click());
    await settle();
    expect(sheetBtn.getAttribute('aria-expanded')).toBe('true');
    const compScr = await screenNow();
    const compBar = seenIn(compScr, { left: boxOf(compact.host.querySelector('.asi-book-header')!).left + 120, right: boxOf(compact.host.querySelector('.asi-book-header')!).left + 160, top: boxOf(compact.host.querySelector('.asi-book-header')!).top + 4, bottom: boxOf(compact.host.querySelector('.asi-book-header')!).bottom - 4 }).ground;
    expect(contrast(fillAt(compScr, sheetBtn), compBar)).toBeGreaterThanOrEqual(3);
    expect(seenIn(compScr, textBox(sheetBtn)).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('meets contrast for placeholders, error text, chevron, swatches and current rows, raises small targets and clears focus rings', async () => {
    setTheme(theme);
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme, outline: OUTLINE });
    book = opened;
    opened.frame.closest<HTMLElement>('.asi-panel-layer')!.style.cssText = 'position: fixed; inset: 0;';
    act(() => {
      opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 3, rects: [[60, 90, 200, 110]], text: 'Gate text', color: 'yellow', createdAt: 1 } });
      opened.job.reader.edit({ type: 'toggleBookmark', page: 3 });
    });
    await settle();

    // Target sizes & zero focus rings on custom buttons
    const whereBtn = opened.host.querySelector<HTMLButtonElement>('button.asi-book-bar__where')!;
    expect(whereBtn.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
    const searchInput = opened.host.querySelector<HTMLInputElement>('.asi-reader-side__search-field')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(searchInput, 'Wight');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(200);
    const clearBtn = opened.host.querySelector<HTMLButtonElement>('.asi-reader-side__search-clear')!;
    expect([clearBtn.getBoundingClientRect().width >= 24, clearBtn.getBoundingClientRect().height >= 24]).toEqual([true, true]);

    // Current outline row above search match keeps >= 4.5:1 contrast
    const aboveCurrent = opened.host.querySelector<HTMLButtonElement>('.asi-reader-side__tree-item[data-above] .asi-reader-side__row[aria-current="true"]')!;
    const sideScr = await screenNow();
    expect(seenIn(sideScr, textBox(aboveCurrent.querySelector('.asi-reader-side__text')!)).ratio).toBeGreaterThanOrEqual(4.5);

    // Highlight popover: swatch >= 3:1 edge contrast, >= 8px gap (no ring overlap), no press tint, 30px actions
    const sheet = opened.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="3"]')!;
    const sb = boxOf(sheet);
    const cx = sb.left + (120 / PAGE.width) * (sb.right - sb.left);
    const cy = sb.top + (100 / PAGE.height) * (sb.bottom - sb.top);
    act(() => {
      sheet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: cx, clientY: cy }));
      sheet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: cx, clientY: cy }));
    });
    await settle(240);
    const pop = opened.host.querySelector<HTMLElement>('.asi-reader-popover')!;
    const swatches = [...pop.querySelectorAll<HTMLButtonElement>('.asi-reader-popover__color')];
    expect(swatches[1]!.getBoundingClientRect().left - swatches[0]!.getBoundingClientRect().right).toBeGreaterThanOrEqual(8);
    const popScr = await screenNow();
    const pb = boxOf(pop);
    const popBg = seenIn(popScr, { left: pb.left + 40, right: pb.left + 60, top: pb.top + 3, bottom: pb.top + 6 }).ground;
    for (const sw of swatches) {
      const swb = boxOf(sw);
      const midX = (swb.left + swb.right) / 2;
      const best = Math.max(
        contrast(popScr(midX, swb.top), popBg),
        contrast(popScr(midX, swb.top + 1), popBg),
        contrast(popScr(midX, (swb.top + swb.bottom) / 2), popBg),
      );
      expect(best).toBeGreaterThanOrEqual(3);
    }
    force(swatches[1]!, 'active');
    await settle(160);
    expect([getComputedStyle(swatches[1]!).backgroundImage, getComputedStyle(swatches[1]!).backgroundSize]).toEqual(['none', '0px 0px']);
    force(swatches[1]!, 'focus');
    expect([getComputedStyle(swatches[1]!).outlineStyle, getComputedStyle(swatches[1]!).boxShadow.includes('3px')]).toEqual(['none', false]);
    force(swatches[1]!, null);
    for (const action of pop.querySelectorAll<HTMLButtonElement>('.asi-reader-popover__actions button')) {
      expect([Math.round(action.getBoundingClientRect().width), Math.round(action.getBoundingClientRect().height)]).toEqual([30, 30]);
    }

    // Token tool: remove button >= 24px and token name placeholder >= 4.5:1
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)!.click());
    await settle(240);
    act(() => opened.job.tokens?.book.edit({ type: 'addToken', crop: { page: 3, rect: [55, 115, 155, 215] }, name: '' }));
    await settle(240);
    const tokenRemove = opened.host.querySelector<HTMLButtonElement>('.asi-book-token__remove')!;
    expect([tokenRemove.getBoundingClientRect().width >= 24, tokenRemove.getBoundingClientRect().height >= 24]).toEqual([true, true]);
    const tokenName = opened.host.querySelector<HTMLTextAreaElement>('.asi-token-cell__name')!;
    const tokScr = await screenNow();
    expect(seenIn(tokScr, { left: boxOf(tokenName).left, right: boxOf(tokenName).left + 50, top: boxOf(tokenName).top, bottom: boxOf(tokenName).bottom }).ratio).toBeGreaterThanOrEqual(4.5);

    // House rule: no keyboard focus rings on custom buttons even under Obsidian's button:focus-visible rule
    const tokenShow = opened.host.querySelector<HTMLButtonElement>('.asi-token-cell__open')!;
    for (const el of [whereBtn, aboveCurrent, tokenShow]) {
      force(el, 'focus');
      const st = getComputedStyle(el);
      expect([st.outlineStyle, st.boxShadow]).toEqual(['none', 'none']);
      force(el, null);
    }

    // Dialog: .asi-input stays within body width, placeholder & error >= 4.5:1, Select chevron >= 3:1
    const host = document.body.appendChild(document.createElement('div'));
    host.className = 'asi-importer';
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    await act(async () => {
      root.render(React.createElement(Dialog, {
        open: true, title: 'Import options', icon: RotateCcw, onClose: () => undefined,
        footer: React.createElement(Button, { type: 'button', variant: 'outline', size: 'sm' }, 'Cancel'),
        children: React.createElement(React.Fragment, null,
          React.createElement('p', { className: 'asi-error' }, 'Folder is missing'),
          React.createElement('input', { type: 'text', className: 'asi-input', placeholder: 'Folder name' }),
          React.createElement('span', { id: 'sel-lbl', className: 'asi-field-label' }, 'Collection'),
          React.createElement(Select, { value: '', placeholder: 'Pick one', labelledBy: 'sel-lbl', options: [{ value: 'a', label: 'Alpha' }], onChange: () => undefined }),
        ),
      }));
    });
    await settle(300);
    const dlgBody = host.querySelector<HTMLElement>('.asi-dialog__body')!;
    const dlgInput = host.querySelector<HTMLInputElement>('.asi-input')!;
    expect(dlgInput.getBoundingClientRect().right).toBeLessThanOrEqual(dlgBody.getBoundingClientRect().right);
    expect(dlgBody.scrollWidth).toBeLessThanOrEqual(dlgBody.clientWidth);
    const dlgScr = await screenNow();
    expect(seenIn(dlgScr, textBox(host.querySelector('.asi-error')!)).ratio).toBeGreaterThanOrEqual(4.5);
    expect(seenIn(dlgScr, { left: boxOf(dlgInput).left + 6, right: boxOf(dlgInput).left + 90, top: boxOf(dlgInput).top + 4, bottom: boxOf(dlgInput).bottom - 4 }).ratio).toBeGreaterThanOrEqual(4.5);
    expect(seenIn(dlgScr, boxOf(host.querySelector('.asi-select-chevron')!)).ratio).toBeGreaterThanOrEqual(3);
  });
});
