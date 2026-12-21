import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { WORDS } from '../support/searchBook';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The open search and the room of the reader's bar, in the real panel in Chromium, measured as the panel narrows step
 * by step: the bar is one row at every width and in every frame from the one the search opens in, holding all its
 * controls with the field at 240 px at least wherever they fit so, and else only the page steps and the field, the
 * change made just where the controls stop fitting, with the side panel open or not, floating or over the whole view.
 */

const LEAST = 240;
const STEP = 8;
/** Under two rows of the bar's 30 px controls with its insets. */
const ONE_ROW = 64;

let book: ToolBook | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0';
  pdf = await readySearchPdf();
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await page.viewport(1280, 800);
});

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

/** The bar's parts that take room in its row, each by its class and a button's icon, which stay as labels and layouts change. */
function shown(bar: HTMLElement): Map<string, HTMLElement> {
  const parts = [...bar.children].filter((part): part is HTMLElement => part instanceof HTMLElement && part.getClientRects().length > 0 && !['absolute', 'fixed'].includes(getComputedStyle(part).position));
  return new Map(parts.map((part) => [`${part.className}|${part.matches('button') ? part.querySelector('svg')?.getAttribute('class') : ''}`, part]));
}

interface Seen {
  readonly width: number;
  readonly crowded: boolean;
  readonly narrow: boolean;
  readonly field: number;
}

/** What the bar holds with the search open: one row, and either every control with the field at its least or only the page steps and the field. */
function look(host: HTMLElement, controls: readonly string[], width: number): Seen {
  const bar = one(host, '.asi-reader-bar');
  const find = one(bar, '.asi-book-find');
  const field = one(find, '.asi-book-find__field').getBoundingClientRect().width;
  const parts = shown(bar);
  const tops = [...parts.values()].map((part) => part.getBoundingClientRect().top + part.getBoundingClientRect().height / 2);
  const at = `${width} px: ${[...parts.keys()].join(', ')}`;
  expect(bar.getBoundingClientRect().height, at).toBeLessThan(ONE_ROW);
  expect(Math.max(...tops) - Math.min(...tops), at).toBeLessThan(4);
  const crowded = find.hasAttribute('data-crowded');
  if (crowded) {
    expect([...parts.values()].map((part) => part.classList.contains('asi-book-find') || part.classList.contains('asi-book-bar__pages')), at).not.toContain(false);
  } else {
    expect(controls.filter((control) => !parts.has(control)), at).toEqual([]);
    expect(field, at).toBeGreaterThanOrEqual(LEAST);
  }
  return { width, crowded, narrow: host.querySelector('[data-narrow]') !== null, field };
}

/** Opens the search, the bar's height taken in every frame from before the press until it stands open. */
async function openWatched(host: HTMLElement): Promise<number[]> {
  const heights: number[] = [];
  let watching = true;
  const frame = (): void => {
    const bar = host.querySelector('.asi-reader-bar');
    if (bar && host.querySelector('.asi-book-find[data-open]')) heights.push(bar.getBoundingClientRect().height);
    if (watching) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  await typeSearch(host, WORDS.title);
  watching = false;
  return heights;
}

/** The book's panel with the side panel `side`, and what its bar shows with the search closed. */
async function opened(mode: 'floating' | 'full', width: number, side: boolean): Promise<{ host: HTMLElement; frame: HTMLElement; controls: string[] }> {
  if (!pdf) throw new Error('no book');
  book = await openSearchBook(pdf, { mode, width, height: 700, page: 3 });
  const { host, frame } = book;
  const toggle = one(host, `[aria-label="${t('reader.side.hide')}"], [aria-label="${t('reader.side.show')}"]`);
  if ((toggle.getAttribute('aria-expanded') === 'true') !== side) await userEvent.click(toggle);
  await settle(300);
  expect(one(host, '.asi-reader-bar').getBoundingClientRect().height).toBeLessThan(ONE_ROW);
  const controls = [...shown(one(host, '.asi-reader-bar')).entries()].filter(([, part]) => !part.classList.contains('asi-book-find')).map(([name]) => name);
  return { host, frame, controls };
}

describe('the open search and the room of the reader\'s bar', () => {
  it.each([true, false])('keeps a floating panel\'s bar to one row at every width, all its controls beside a field of 240 px where they fit, the side panel open: %s', (side) => unacted(async () => {
    const { host, frame, controls } = await opened('floating', 1240, side);
    const heights = await openWatched(host);
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.max(...heights)).toBeLessThan(ONE_ROW);
    const seen: Seen[] = [];
    for (let width = 1240; width >= 520; width -= STEP) {
      frame.style.width = `${width}px`;
      await settle(80);
      seen.push(look(host, controls, width));
    }
    expect(seen.some((each) => each.crowded), 'the narrow layout somewhere').toBe(true);
    expect(seen.some((each) => !each.crowded), 'all the controls somewhere').toBe(true);
    // Where the controls stop fitting, by one step: there the field had less than a step more than its least.
    for (const [wider, narrower] of seen.slice(0, -1).map((each, at) => [each, seen[at + 1]] as const)) {
      if (!narrower || wider.crowded || !narrower.crowded || wider.narrow !== narrower.narrow) continue;
      expect(wider.field, `${wider.width} → ${narrower.width} px`).toBeLessThan(LEAST + STEP);
    }
  }), 120_000);

  it.each([[1280, false], [1000, true]] as const)('keeps a panel over the whole view %i px wide, the side panel open, to one row, crowded: %s', (width, crowded) => unacted(async () => {
    await page.viewport(width, 800);
    const { host, controls } = await opened('full', width, true);
    const heights = await openWatched(host);
    expect(Math.max(...heights)).toBeLessThan(ONE_ROW);
    expect(look(host, controls, width).crowded).toBe(crowded);
  }), 120_000);
});
