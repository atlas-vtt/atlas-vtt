import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/geometry/rect';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A highlight's note in a real browser, where Obsidian's editor is not at hand and the note is written in the plain
 * field: it opens on the note's button alone with the caret in it, every key typed stays in it (no page turns, no key of
 * the book's), Escape closes it with its text kept, and a note near any edge of the page stays inside the view, grows
 * to its limit and then scrolls, and never moves the page.
 */

const MIDDLE: readonly Rect[] = [[70, 99, 191, 113]];
const FOOT_RIGHT: readonly Rect[] = [[470, 760, 600, 774]];
const HEAD_LEFT: readonly Rect[] = [[8, 10, 120, 24]];
/** Low on the page, yet high enough that its popover stands under it, where a note runs past the view's foot. */
const LOW: readonly Rect[] = [[300, 580, 420, 594]];

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

interface Opened {
  readonly one: ToolBook;
  readonly sheet: HTMLElement;
  /** The page's place on screen, and how far its view is scrolled. */
  readonly where: () => string;
}

/** A book open at page 4 with one highlight over `rects`, that highlight pressed open. */
async function opened(rects: readonly Rect[], mode: 'floating' | 'full' = 'floating', note?: string): Promise<Opened> {
  const one = await openToolBook({ mode, width: 1100, height: 760, page: 4, layout: 'single' });
  book = one;
  act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: 'h', page: 4, rects, text: 'Open the gate', color: 'yellow', createdAt: 1, ...(note ? { note } : {}) } }));
  await settle(600);
  const sheet = one.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]');
  if (!sheet) throw new Error('no page');
  const [left, top, right, bottom] = box(sheet);
  const [x0, y0, x1, y1] = rects[0] ?? [0, 0, 0, 0];
  const middle = { x: left + (((x0 + x1) / 2) / PAGE.width) * (right - left), y: top + (((y0 + y1) / 2) / PAGE.height) * (bottom - top) };
  await userEvent.pointer([{ coords: middle }, { keys: '[MouseLeft>]' }, { keys: '[/MouseLeft]' }]);
  await settle();
  const scroller = one.host.querySelector('.asi-book-spread');
  const where = (): string => `${box(sheet).map(Math.round).join()} ${scroller?.scrollTop ?? 0},${scroller?.scrollLeft ?? 0}`;
  return { one, sheet, where };
}

const noteButton = (one: ToolBook): HTMLElement | null => one.host.querySelector<HTMLElement>('.asi-reader-popover__note');
const field = (one: ToolBook): HTMLTextAreaElement | null => one.host.querySelector('.asi-reader-note__field');
const shownPage = (one: ToolBook): string | null => one.host.querySelector('.asi-reader-page[data-reader-page]')?.getAttribute('data-reader-page') ?? null;

/** Whether `inner` lies inside `outer` on screen, to the pixel. */
function inside(inner: Element, outer: Element): boolean {
  const [left, top, right, bottom] = box(inner);
  const [oLeft, oTop, oRight, oBottom] = box(outer);
  return left >= oLeft - 0.5 && top >= oTop - 0.5 && right <= oRight + 0.5 && bottom <= oBottom + 0.5;
}

describe('a highlight\'s note in the plain field', () => {
  it('opens on its button alone, with the caret in it, and every key typed stays in it until Escape closes it with its text kept', async () => {
    const { one, where } = await opened(MIDDLE);
    const unopened = one.host.querySelector('.asi-reader-note');
    const before = where();
    noteButton(one)?.click();
    await settle();
    const focused = document.activeElement === field(one);
    await userEvent.keyboard('## Lair{Enter}- cold{PageDown}{ArrowRight}{ArrowDown}{End}{Home} {Backspace}');
    await settle();
    const typed = [one.job.reader.store.getState().highlights[0]?.note, shownPage(one), where() === before];
    await userEvent.keyboard('{Escape}');
    await settle();
    expect([unopened, focused, typed, field(one), one.host.querySelector('.asi-reader-note__text')?.textContent, one.host.querySelector('.asi-reader-popover') !== null]).toEqual([
      null, true, ['## Lair\n- cold', '4', true], null, '## Lair\n- cold', true,
    ]);
  });

  it('is not the book\'s to search from: Ctrl+F typed in it leaves the book\'s search shut', async () => {
    const { one } = await opened(MIDDLE);
    noteButton(one)?.click();
    await settle();
    await userEvent.keyboard('{Control>}f{/Control}');
    await settle();
    expect([document.activeElement === field(one), one.host.querySelector('.asi-book-find[data-open]') !== null]).toEqual([true, false]);
  });

  for (const [name, rects, mode] of [['the page\'s foot at its right', FOOT_RIGHT, 'floating'], ['the page\'s head at its left', HEAD_LEFT, 'floating'], ['the page\'s foot over the whole view', FOOT_RIGHT, 'full'], ['the last quarter of the page', LOW, 'floating']] as const) {
    it(`stays inside the view near ${name}, grows to its limit and scrolls, and leaves the page where it was`, async () => {
      const { one, where } = await opened(rects, mode);
      const before = where();
      noteButton(one)?.click();
      await settle();
      await userEvent.keyboard(Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join('{Enter}'));
      await settle();
      const popover = one.host.querySelector('.asi-reader-popover');
      const note = one.host.querySelector<HTMLElement>('.asi-reader-note');
      const view = one.host.querySelector('.asi-book-spread');
      if (!popover || !note || !view) throw new Error('no note');
      expect([inside(popover, view), note.scrollHeight > note.clientHeight + 20, note.getBoundingClientRect().height <= 262, where() === before]).toEqual([true, true, true, true]);
    });
  }

  it('shows a long note low on the page inside the view, though its text is drawn after the popover is placed', async () => {
    const { one, where } = await opened(LOW, 'floating', 'The ferryman knows the way. '.repeat(60));
    const before = where();
    await settle();
    const popover = one.host.querySelector('.asi-reader-popover');
    const view = one.host.querySelector('.asi-book-spread');
    if (!popover || !view) throw new Error('no popover');
    const note = one.host.querySelector<HTMLElement>('.asi-reader-note');
    expect([(note?.scrollHeight ?? 0) > (note?.clientHeight ?? 0), inside(popover, view), where() === before]).toEqual([true, true, true]);
  });
});
