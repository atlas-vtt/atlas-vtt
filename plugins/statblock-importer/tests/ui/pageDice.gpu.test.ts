import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import { Menu } from 'obsidian';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { inPageWorkers } from '../support/inPageWorkers';
import { compiledMupdf } from '../support/mupdfWasm';
import { sha256Of } from '../support/searchBook';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * Click-to-roll dice expressions in a real PDF through the plugin's MuPDF worker:
 * verifies every roll Atlas finds a link (a bonus printed alone too), the faint underline at rest, the frame and fill under the pointer, the hover tooltip, left-click rolling with normalized formulas & document,
 * right-click advantage/disadvantage menu, text selection across dice without firing rolls, margin cropping
 * keeping hit boxes aligned, and rendering nothing when Atlas lacks `api.dice`.
 */

const PAGE_W = 500;
const PAGE_H = 650;

let pdf: { bytes: ArrayBuffer; sha256: string } | null = null;
let book: ToolBook | null = null;

async function dicePdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 4; i++) {
    const sheet = doc.addPage([PAGE_W, PAGE_H]);
    sheet.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(0.97, 0.95, 0.9) });
    if (i === 1) {
      // Wide margins (~16% sides, ~15% top/bottom) so margin cropping significantly shifts & scales text.
      sheet.drawText('Strike deals 2d6 + 3 fire damage on a hit.', { x: 85, y: 520, size: 13, font, color: rgb(0.1, 0.1, 0.1) });
      sheet.drawText('Weak blow deals 1d8 \u2013 1 cold damage, roll d20 to resist.', { x: 85, y: 480, size: 13, font, color: rgb(0.1, 0.1, 0.1) });
      sheet.drawText('Traps: 3D view, 5 ft reach, +4 bonus, year 2024.', { x: 85, y: 440, size: 13, font, color: rgb(0.1, 0.1, 0.1) });
      // The text layer has spaces whose boxes overlap the digits, as in an OCR layer.
      const first = 'Fort + ';
      const second = '16, Cha +1 ';
      const middle = 85 + font.widthOfTextAtSize(first.trimEnd(), 12) + 0.4;
      sheet.drawText(first, { x: 85, y: 400, size: 12, font });
      sheet.drawText(second, { x: middle, y: 400, size: 12, font });
      sheet.drawText('3', { x: middle + font.widthOfTextAtSize(second.trimEnd(), 12) - 0.5, y: 400, size: 12, font });
      sheet.drawText('Move +10 feet. See page 16.', { x: 85, y: 360, size: 12, font });
      sheet.drawText('Footer line for page bounds.', { x: 85, y: 110, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
    } else {
      sheet.drawText(`Chapter page ${i + 1}`, { x: 85, y: 520, size: 14, font, color: rgb(0.1, 0.1, 0.1) });
    }
  }
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

beforeAll(async () => {
  await page.viewport(1280, 860);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const bytes = await dicePdf();
  pdf = { bytes, sha256: await sha256Of(bytes) };
}, 120_000);

afterEach(async () => {
  Reflect.set(Menu, 'shown', null);
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

async function openDiceBook(dice = true): Promise<ToolBook> {
  if (!pdf) throw new Error('no PDF');
  book = await openToolBook({
    mode: 'floating',
    width: 1000,
    height: 760,
    page: 1,
    layout: 'single',
    dice,
    collectionId: 'dragons',
    pdf: { ...pdf, workers: inPageWorkers() },
  });
  await settle(500);
  return book;
}

function sheetOf(one: ToolBook): HTMLElement {
  const el = one.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="1"]');
  if (!el) throw new Error('no page 1');
  return el;
}

async function waitForDiceButtons(one: ToolBook): Promise<HTMLButtonElement[]> {
  for (let tries = 0; tries < 50; tries++) {
    const found = [...sheetOf(one).querySelectorAll<HTMLButtonElement>('.asi-reader-dice')];
    if (found.length > 0) return found;
    await settle(80);
  }
  return [];
}

describe('click-to-roll dice in PDF text', () => {
  it('links every roll, a bare bonus too, shows tooltip on hover, rolls on click with the book\'s collection, and offers advantage/disadvantage on right-click', async () => {
    const one = await openDiceBook(true);
    const buttons = await waitForDiceButtons(one);

    // 2d6+3, 1d8-1, d20 and the bare +4 are dice links; 3D, 5 ft and 2024 render nothing.
    expect(buttons.map((btn) => btn.getAttribute('data-dice-formula'))).toEqual(['2d6+3', '1d8-1', 'd20', '+4', '+16', '+13']);

    const first = buttons[0]!;
    expect(first.getAttribute('aria-label')).toBe(t('reader.dice.roll', { formula: '2d6+3' }));
    // At rest: no fill, a faint underline along the roll's foot, so a reader sees it can be clicked.
    const rest = getComputedStyle(first);
    expect(rest.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(rest.boxShadow).toMatch(/ 0px -1px 0px 0px inset$/);

    // Hover frames it and fills it lightly, and shows the tooltip ("Roll 2d6+3").
    await userEvent.hover(first);
    await settle(450);
    const hovered = getComputedStyle(first);
    expect(hovered.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(hovered.boxShadow).toMatch(/ 0px 0px 0px 1px inset$/);
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe(t('reader.dice.roll', { formula: '2d6+3' }));

    // Left-click rolls normalized formula with book label and ownerDocument.
    await userEvent.click(first);
    await userEvent.click(buttons[1]!);
    await userEvent.click(buttons[2]!);
    await userEvent.click(buttons[3]!);
    await userEvent.click(buttons[4]!);
    await userEvent.click(buttons[5]!);
    await settle(150);
    expect(one.rolls).toEqual([
      { formula: '2d6+3', options: { label: 'Book', collectionId: 'dragons', document } },
      { formula: '1d8-1', options: { label: 'Book', collectionId: 'dragons', document } },
      { formula: 'd20', options: { label: 'Book', collectionId: 'dragons', document } },
      { formula: '+4', options: { label: 'Book', collectionId: 'dragons', document } },
      { formula: '+16', options: { label: 'Book', collectionId: 'dragons', document } },
      { formula: '+13', options: { label: 'Book', collectionId: 'dragons', document } },
    ]);

    // Right-click opens dice context menu with normal, advantage, and disadvantage items.
    one.rolls.length = 0;
    Reflect.set(Menu, 'shown', null);
    act(() => {
      first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    });
    const menu = Reflect.get(Menu, 'shown') as { items: { title: string; handler: ((ev: MouseEvent) => void) | null }[] } | null;
    expect(menu?.items.map((item) => item.title)).toEqual([
      t('reader.dice.roll', { formula: '2d6+3' }),
      t('reader.dice.advantage'),
      t('reader.dice.disadvantage'),
    ]);
    act(() => {
      menu?.items[1]?.handler?.(new MouseEvent('click'));
      menu?.items[2]?.handler?.(new MouseEvent('click'));
    });
    expect(one.rolls).toEqual([
      { formula: '2d6+3', options: { label: 'Book', collectionId: 'dragons', advantage: 'advantage', document } },
      { formula: '2d6+3', options: { label: 'Book', collectionId: 'dragons', advantage: 'disadvantage', document } },
    ]);

    // A bare bonus takes a side too: Atlas rolls it by the collection's dice set's rule.
    one.rolls.length = 0;
    act(() => {
      buttons[3]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
    });
    const bonusMenu = Reflect.get(Menu, 'shown') as { items: { handler: ((ev: MouseEvent) => void) | null }[] } | null;
    act(() => bonusMenu?.items[1]?.handler?.(new MouseEvent('click')));
    expect(one.rolls).toEqual([{ formula: '+4', options: { label: 'Book', collectionId: 'dragons', advantage: 'advantage', document } }]);
  });

  it('keeps text selection across dice working without firing a roll and keeps hit boxes aligned under margin crop', async () => {
    const one = await openDiceBook(true);
    const buttons = await waitForDiceButtons(one);
    expect(buttons.length).toBe(6);

    // Hover the page so TextLayer mounts.
    const sheet = sheetOf(one);
    await userEvent.hover(sheet);
    await settle(350);

    const span = [...sheet.querySelectorAll<HTMLElement>('.asi-reader-text__span')].find((el) => el.textContent?.includes('2d6 + 3'));
    if (!span) throw new Error('no span containing 2d6 + 3');
    const [sx0, sy0, sx1, sy1] = box(span);
    const midY = (sy0 + sy1) / 2;

    // Drag across the entire line containing "2d6 + 3": must select text and open SelectionPopover, NEVER roll dice.
    await userEvent.pointer([
      { coords: { x: sx0 + 2, y: midY } },
      { keys: '[MouseLeft>]' },
      { coords: { x: sx1 - 2, y: midY } },
      { keys: '[/MouseLeft]' },
    ]);
    await settle(300);

    expect(one.rolls).toEqual([]);
    expect(document.getSelection()?.toString()).toContain('2d6 + 3');
    expect(sheet.querySelector(`.asi-reader-popover[aria-label="${t('reader.selection.label')}"]`)).not.toBeNull();

    // Clear selection via Escape.
    act(() => one.escape());
    await settle(200);

    // Enable custom margin crop -> dice button stays tightly aligned over its text span and clickable.
    act(() => one.job.reader.edit({ type: 'crop', crop: { mode: 'custom', x: 0.14, y: 0.12 } }));
    await settle(500);
    expect(sheet.hasAttribute('data-cropped')).toBe(true);

    const croppedSpan = [...sheet.querySelectorAll<HTMLElement>('.asi-reader-text__span')].find((el) => el.textContent?.includes('2d6 + 3'))!;
    const croppedDice = sheet.querySelector<HTMLButtonElement>('.asi-reader-dice[data-dice-formula="2d6+3"]')!;
    const spanRect = croppedSpan.getBoundingClientRect();
    const diceRect = croppedDice.getBoundingClientRect();
    // The dice hit box lies inside its line span vertically and horizontally.
    expect(diceRect.left).toBeGreaterThanOrEqual(spanRect.left - 2);
    expect(diceRect.right).toBeLessThanOrEqual(spanRect.right + 2);
    expect(Math.abs((diceRect.top + diceRect.bottom) / 2 - (spanRect.top + spanRect.bottom) / 2)).toBeLessThan(3);

    await userEvent.click(croppedDice);
    await settle(150);
    expect(one.rolls).toEqual([{ formula: '2d6+3', options: { label: 'Book', collectionId: 'dragons', document } }]);
  });

  it('renders no dice overlays when Atlas lacks api.dice', async () => {
    const one = await openDiceBook(false);
    await settle(500);
    expect(sheetOf(one).querySelectorAll('.asi-reader-dice').length).toBe(0);
  });
});
