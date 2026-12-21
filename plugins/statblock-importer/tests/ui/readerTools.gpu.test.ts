import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box, type Box } from '../support/bookOnlyPanel';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The token tool turned on and off over a real book in its panel: the pages stay where they are, drawn as they were and
 * rendered no more, their text layer kept; the side panel comes back as it was; Escape first lets go of what is under
 * way in the tool, then leaves it; Zen mode gives way to the tool and comes back after it.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  // A pointer made by a test is no pointer the browser holds, so it cannot be captured; the tool's drag goes on without.
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

/** How far an elevated surface's shadow reaches past its box. */
const SHADOW = 16;

/** Long enough for a spread's renders at the zoom to have settled (`SpreadView`). */
const settle = (ms = 500): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

const tool = (opened: ToolBook): HTMLButtonElement => element<HTMLButtonElement>(opened.host, `.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`);

async function press(button: HTMLButtonElement): Promise<void> {
  act(() => button.click());
  await settle();
}

const pages = (opened: ToolBook): HTMLElement[] => [...opened.host.querySelectorAll<HTMLElement>('.asi-reader-page')];
/** Whether the elements are those of `before`, each the very same element, not one like it. */
const same = (now: readonly Element[], before: readonly Element[]): boolean => now.length === before.length && now.every((each, at) => each === before[at]);
const canvases = (opened: ToolBook): HTMLCanvasElement[] => [...opened.host.querySelectorAll<HTMLCanvasElement>('.asi-reader-page canvas.asi-book-page__canvas')];

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly colour: Rgb;
}

/** The colour on screen of every third pixel of the pages, row by row. */
async function pageSpots(opened: ToolBook): Promise<Spot[]> {
  const pixel = await screenPixels();
  const spots: Spot[] = [];
  for (const [left, top, right, bottom] of pages(opened).map((each) => box(each))) {
    for (let y = Math.ceil(top); y < bottom; y += 3) for (let x = Math.ceil(left); x < right; x += 3) spots.push({ x, y, colour: pixel(x, y) });
  }
  return spots;
}

/** How many spots changed colour, but where `cover` lies over the pages. */
function changed(now: readonly Spot[], before: readonly Spot[], cover: Box | null = null): number {
  const under = (spot: Spot): boolean => cover !== null && spot.x >= cover[0] && spot.x <= cover[2] && spot.y >= cover[1] && spot.y <= cover[3];
  return now.filter((spot, at) => !under(spot) && !near(spot.colour, before[at]?.colour ?? [-9, -9, -9], 2)).length;
}

/** A press and a move on the page `layer` covers, at points in its own pixels, the button still held. */
function startDrag(layer: Element, [x0, y0]: readonly [number, number], [x1, y1]: readonly [number, number]): void {
  const at = layer.getBoundingClientRect();
  act(() => {
    layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: at.left + x0, clientY: at.top + y0 }));
    layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: at.left + x1, clientY: at.top + y1 }));
  });
}

describe('the token tool over the reader\'s pages', () => {
  it('comes and goes without a page rendered again or moved, every pixel of the pages drawn as it was, the panel growing by the token panel', async () => {
    book = await openToolBook({ mode: 'floating', width: 960, height: 700, page: 3 });
    await settle();
    const drawn = canvases(book);
    const boxes = pages(book).map((each) => box(each));
    const rendered = book.renders.length;
    const before = await pageSpots(book);
    const frame = box(book.frame);
    expect([drawn.length, rendered > 0]).toEqual([2, true]);

    await press(tool(book));
    expect([tool(book).getAttribute('aria-pressed'), book.host.querySelectorAll('.asi-reader-page .asi-token-layer').length]).toEqual(['true', 2]);
    expect(box(book.frame)).toEqual([frame[0], frame[1], frame[2] + 264, frame[3]]);
    expect([same(canvases(book), drawn), pages(book).map((each) => box(each)), book.renders.length]).toEqual([true, boxes, rendered]);
    // Only the line that says what the tool does lies over the pages, with its shadow.
    const [left, top, right, bottom] = box(element(book.host, '.asi-book-status'));
    expect(changed(await pageSpots(book), before, [left - SHADOW, top - SHADOW, right + SHADOW, bottom + SHADOW])).toBe(0);

    await press(tool(book));
    expect([tool(book).getAttribute('aria-pressed'), book.host.querySelector('.asi-token-layer'), book.host.querySelector('.asi-book-status')]).toEqual(['false', null, null]);
    expect(box(book.frame)).toEqual(frame);
    expect([same(canvases(book), drawn), pages(book).map((each) => box(each)), book.renders.length]).toEqual([true, boxes, rendered]);
    expect(changed(await pageSpots(book), before)).toBe(0);
  });

  it('keeps the text layer the pointer brought up, takes the pointer from it while on, and gives it back', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    await settle();
    const [first] = pages(book);
    if (!first) throw new Error('no page');
    await userEvent.hover(first, { position: { x: 120, y: 200 } });
    await settle(300);
    const text = element(first, '.asi-reader-text');
    await press(tool(book));
    // The pointer goes on over the tool's layer, which lies on the page in the document.
    await userEvent.hover(first, { position: { x: 200, y: 320 } });
    await settle(100);
    const hit = document.elementFromPoint(box(first)[0] + 120, box(first)[1] + 200);
    expect([first.contains(text), hit?.closest('.asi-token-layer') !== null]).toEqual([true, true]);
    await press(tool(book));
    expect([first.querySelector('.asi-reader-text') === text, document.elementFromPoint(box(first)[0] + 120, box(first)[1] + 200)?.closest('.asi-token-layer')]).toEqual([true, null]);
  });

  it('leaves the side panel as it was, the same element with the list it showed, and stands its own panel at the right', async () => {
    book = await openToolBook({ mode: 'floating', width: 960, height: 700, page: 3 });
    await settle(200);
    const side = element(book.host, '.asi-reader-side');
    const highlights = [...side.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) => each.textContent === t('reader.side.highlights'));
    act(() => highlights?.click());
    const place = box(side);
    await press(tool(book));
    const list = element(book.host, '.asi-reader-end.asi-token-side');
    const kept = [element(book.host, '.asi-reader-side') === side, box(side), getComputedStyle(side).visibility, side.inert, box(list)[0] >= box(element(book.host, '.asi-reader__spread'))[2] - 1];
    await press(tool(book));
    expect(kept).toEqual([true, place, 'visible', false, true]);
    expect([element(book.host, '.asi-reader-side') === side, book.host.querySelector('.asi-token-side'), side.querySelector('[role="radio"][aria-checked="true"]')?.textContent]).toEqual([true, null, t('reader.side.highlights')]);
  });

  it('turns to the page an entry of the side panel names, pressed while the tool is on, and stays on', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    const opened = book;
    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 8 }));
    // A book without an outline opens its side panel on its pages.
    const bookmarks = [...element(opened.host, '.asi-reader-side').querySelectorAll<HTMLElement>('[role="radio"]')].find((each) => each.textContent === t('reader.side.bookmarks'));
    act(() => bookmarks?.click());
    await settle(200);
    await press(tool(opened));
    await userEvent.click(element(opened.host, '.asi-reader-side .asi-book-marks__go'));
    await settle();
    expect([opened.job.reader.store.getState().page, tool(opened).getAttribute('aria-pressed'), opened.host.querySelectorAll('.asi-reader-page .asi-token-layer').length > 0]).toEqual([8, 'true', true]);
  });

  it('is left by Escape once the square drawn or moved in it is let go, and not before', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    await press(tool(book));
    startDrag(element(book.host, '.asi-token-layer'), [40, 60], [160, 180]);
    expect(book.host.querySelector('.asi-book-crop')).not.toBeNull();
    expect([book.escape(), book.host.querySelector('.asi-book-crop'), tool(book).getAttribute('aria-pressed')]).toEqual([true, null, 'true']);

    const work = book.job.tokens;
    act(() => work?.book.edit({ type: 'addToken', crop: { page: book?.job.reader.store.getState().page ?? 0, rect: [100, 100, 200, 200] }, name: 'Barrow Wight' }));
    await settle(100);
    startDrag(element(book.host, '.asi-book-token'), [50, 50], [90, 70]);
    expect(book.host.querySelector('.asi-book-token[data-editing]')).not.toBeNull();
    expect([book.escape(), book.host.querySelector('.asi-book-token[data-editing]'), tool(book).getAttribute('aria-pressed')]).toEqual([true, null, 'true']);

    expect([book.escape(), tool(book).getAttribute('aria-pressed'), book.host.querySelector('.asi-token-layer')]).toEqual([true, 'false', null]);
    // Reading, Escape is not the book's: the panel has it.
    expect(book.escape()).toBe(false);
  });

  it('gives Zen mode way: the panel has its box and bars while the tool is on, and its pages\' shape again after', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, bookOnly: true });
    await settle(200);
    const shell = element(book.host, '.asi-book-shell');
    const shaped = (): readonly unknown[] => [shell.hasAttribute('data-book-only'), book?.frame.hasAttribute('data-shaped'), book?.frame.style.width];
    const zen = shaped();
    expect(zen.slice(0, 2)).toEqual([true, true]);
    await press(tool(book));
    // The switch stays in the bar and offers Zen mode, which the tool put aside.
    const enter = element<HTMLButtonElement>(book.host, `.asi-reader-bar [aria-label="${t('reader.bookOnly.on')}"]`);
    expect([...shaped(), getComputedStyle(enter).visibility, enter.getBoundingClientRect().width > 0]).toEqual([false, false, '1100px', 'visible', true]);
    await press(tool(book));
    expect(shaped()).toEqual(zen);
    // By the switch itself the tool is left and the book is in Zen mode again.
    await press(tool(book));
    await press(element<HTMLButtonElement>(book.host, `.asi-reader-bar [aria-label="${t('reader.bookOnly.on')}"]`));
    expect([...shaped(), tool(book).getAttribute('aria-pressed')]).toEqual([...zen, 'false']);
  });
});
