import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { stageStyles } from '../support/kitStage';
import { compiledMupdf } from '../support/mupdfWasm';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';

/**
 * A row of the side panel's bookmarks and highlights under Atlas's rule that tints every pressed button: a press on the
 * row's body tints the whole row, its buttons' part too, and the row's own buttons lie the same distance inside its top,
 * its foot and its end, in a row of one line and of two.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

async function opened(theme: Theme): Promise<ToolBook> {
  book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme });
  const { job } = book;
  act(() => {
    job.reader.edit({ type: 'toggleBookmark', page: 4 });
    job.reader.edit({ type: 'nameBookmark', page: 4, name: 'Bog lights' });
    job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 2, rects: [[60, 90, 200, 110]], text: 'The wight wakes at dusk', color: 'blue', createdAt: 1 } });
    job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page: 2, rects: [[60, 130, 200, 150]], text: 'Those who carry iron across the mire are followed home by the lights and sicken within the week', color: 'yellow', createdAt: 2 } });
  });
  await settle();
  stageStyles();
  // The colour Atlas tints a pressed button with, which Obsidian's theme sets.
  document.body.style.setProperty('--mono-rgb-100', theme === 'dark' ? '255, 255, 255' : '0, 0, 0');
  return book;
}

async function list(root: ParentNode, name: string): Promise<void> {
  const tab = [...root.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === name);
  if (!tab) throw new Error(`no ${name}`);
  await userEvent.click(tab);
  await settle();
}

interface Seen { readonly body: Rgb; readonly end: Rgb; readonly over: Rgb; readonly insets: readonly number[]; readonly radius: string; readonly bodyTint: string; readonly bodyTintSize: string }

/** The row pointed at, its body pressed or not: its colour in its body, at its very end and over its buttons, and how far its last button lies inside it. */
async function seen(row: Element, body: HTMLElement, pressed: boolean): Promise<Seen> {
  // Pointed at in the room at its end, where the pointer is over the row and over none of its buttons.
  const size = row.getBoundingClientRect();
  await userEvent.hover(row, { position: { x: size.width - 2, y: size.height / 2 } });
  // The stage's rules ask for the mark as well as the pointer (`stageStyles`).
  row.toggleAttribute('data-force-hover', true);
  body.toggleAttribute('data-force-active', pressed);
  await settle(250);
  const [left, top, right, bottom] = box(row);
  const buttons = [...row.querySelectorAll('.asi-book-marks__action')];
  const last = buttons[buttons.length - 1];
  if (!last) throw new Error('no button in the row');
  const [, lastTop, lastRight, lastBottom] = box(last);
  const pixel = await screenPixels();
  const style = getComputedStyle(body);
  return {
    body: pixel(left + 4, top + (bottom - top) / 2),
    end: pixel(right - 2, top + (bottom - top) / 2),
    over: pixel(lastRight - 6, top + 2),
    insets: [lastTop - top, bottom - lastBottom, right - lastRight].map((each) => Math.round(each * 2) / 2),
    radius: getComputedStyle(last).borderTopRightRadius,
    bodyTint: style.backgroundImage,
    bodyTintSize: style.backgroundSize,
  };
}

const ROWS = [
  { name: 'a bookmark', tab: 'Bookmarks', row: '.asi-reader-side__body .asi-book-marks__row', body: '.asi-book-marks__go' },
  { name: 'a highlight of one line', tab: 'Highlights', row: '.asi-reader-side__highlight:has(.asi-reader-side__swatch)', body: '.asi-reader-side__row', nth: 0 },
  { name: 'a highlight of two lines', tab: 'Highlights', row: '.asi-reader-side__highlight:has(.asi-reader-side__swatch)', body: '.asi-reader-side__row', nth: 1 },
] as const;

describe('a row of the side panel, pressed', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const each of ROWS) {
      it(`${each.name} is tinted whole, and its buttons lie evenly inside it, ${theme}`, async () => {
        const one = await opened(theme);
        await list(one.host, each.tab);
        const row = one.host.querySelectorAll(each.row)['nth' in each ? each.nth : 0];
        const body = row?.querySelector<HTMLElement>(`:scope > ${each.body}`);
        if (!row || !body) throw new Error('no row');
        const rest = await seen(row, body, false);
        const down = await seen(row, body, true);
        await page.screenshot({ path: `__screenshots__/side-row-press-${each.name.replace(/ /g, '-')}-${theme}.png`, element: one.host.querySelector('.asi-reader-side') ?? row });
        // Atlas's rule reaches the body (so this test can fail), and its tint is drawn nowhere.
        expect(down.bodyTint).toContain('gradient');
        expect(down.bodyTintSize).toBe('0px 0px');
        // Pressed, the row differs from the row pointed at, and alike in its body, at its end and over its buttons.
        expect(near(down.body, rest.body, 3)).toBe(false);
        expect(near(down.end, down.body, 3), `end ${down.end.join()} body ${down.body.join()}`).toBe(true);
        expect(near(down.over, down.body, 3), `over ${down.over.join()} body ${down.body.join()}`).toBe(true);
        // The last button: as far from the row's end as from its top and its foot, its corner the row's less that.
        expect(rest.insets).toEqual([4, 4, 4]);
        expect(rest.radius).toBe('6px');
        // And its last button pointed at, for the eye.
        body.removeAttribute('data-force-active');
        const last = [...row.querySelectorAll('.asi-book-marks__action')].pop();
        if (last) await userEvent.hover(last);
        await settle(250);
        await page.screenshot({ path: `__screenshots__/side-row-button-${each.name.replace(/ /g, '-')}-${theme}.png`, element: one.host.querySelector('.asi-reader-side') ?? row });
      });
    }
  }
});
