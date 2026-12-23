import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { box } from '../support/bookOnlyPanel';
import { realWheel } from '../support/realWheel';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The wheel and a highlight's note, with the browser's own wheel: over the note's popover, or anywhere over the pages
 * while the note is written in, it scrolls the note and never turns the page; with neither, it turns the page again.
 */

const LONG = Array.from({ length: 60 }, (_, at) => `Line ${at + 1} of the ferryman's record.`).join('\n');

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

function part(one: ToolBook, selector: string): HTMLElement {
  const found = one.host.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

/** A book at page 4 whose highlight carries `note`, its popover open and the note not written in. */
async function opened(note: string, size: { readonly width: number; readonly height: number } = { width: 1100, height: 760 }): Promise<ToolBook> {
  const one = await openToolBook({ mode: 'floating', ...size, page: 4, layout: 'single' });
  book = one;
  act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: 'h', page: 4, rects: [[70, 99, 191, 113]], text: 'Open the gate', color: 'yellow', createdAt: 1, note } }));
  await settle(600);
  await userEvent.click(part(one, '.asi-reader-note-badge'));
  await settle();
  return one;
}

/** One notch of the wheel over the middle of `element`, a gesture of its own. */
async function notch(element: Element, deltaY: number): Promise<void> {
  const [left, top, right, bottom] = box(element);
  await act(async () => realWheel((left + right) / 2, (top + bottom) / 2, deltaY));
  await settle(400);
}

const shownPage = (one: ToolBook): string | null => part(one, '.asi-reader-page[data-reader-page]').getAttribute('data-reader-page');

describe('the wheel and a highlight\'s note', () => {
  it('scrolls the note under the pointer, past its end too, and turns no page', async () => {
    const one = await opened(LONG);
    const note = part(one, '.asi-reader-note');
    await notch(note, 120);
    const scrolled = note.scrollTop;
    for (let at = 0; at < 14; at += 1) await notch(note, 400);
    const atFoot = note.scrollTop + note.clientHeight >= note.scrollHeight - 1;
    expect([scrolled > 60, atFoot, shownPage(one)]).toEqual([true, true, '4']);
  });

  it('scrolls the note from the popover\'s buttons', async () => {
    const one = await opened(LONG);
    await notch(part(one, '.asi-reader-popover__row'), 120);
    expect([part(one, '.asi-reader-note').scrollTop, shownPage(one)]).toEqual([120, '4']);
  });

  it('scrolls the note written in from anywhere over the pages, and turns pages again once it is left', async () => {
    const one = await opened(LONG);
    const note = part(one, '.asi-reader-note');
    const pages = part(one, '.asi-reader-page[data-reader-page]');
    const [left, , , bottom] = box(pages);
    const foot = document.body.appendChild(document.createElement('i'));
    foot.style.cssText = `position: fixed; left: ${left + 20}px; top: ${bottom - 20}px; width: 2px; height: 2px; pointer-events: none`;
    try {
      await userEvent.click(part(one, '.asi-reader-note__field'), { position: { x: 10, y: 10 } });
      await settle();
      const from = note.scrollTop;
      await notch(foot, 120);
      const written = [note.scrollTop - from, shownPage(one)];
      await userEvent.keyboard('{Escape}');
      await settle();
      await notch(foot, 120);
      expect([written, shownPage(one)]).toEqual([[120, '4'], '5']);
    } finally {
      foot.remove();
    }
  });

  it('scrolls the note and leaves zoomed pages where they lie', async () => {
    const one = await opened(LONG);
    const spread = part(one, '.asi-book-spread');
    act(() => { part(one, '.asi-reader-popover__row').dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true })); });
    await settle(800);
    const from = [spread.scrollTop, spread.scrollLeft];
    await notch(part(one, '.asi-reader-note'), 120);
    await notch(part(one, '.asi-reader-popover__row'), 120);
    expect([
      spread.scrollHeight > spread.clientHeight + 50, part(one, '.asi-reader-note').scrollTop > 180, [spread.scrollTop, spread.scrollLeft], shownPage(one),
    ]).toEqual([true, true, from, '4']);
  });

  it('turns no page over a note short enough to show whole', async () => {
    const one = await opened('Bones in the moss');
    await notch(part(one, '.asi-reader-note'), 120);
    expect(shownPage(one)).toBe('4');
  });
});

describe('the shadow at the ends of a highlight\'s note', () => {
  /** Whether a shadow lies at the note's top and at its foot. */
  const shadows = (note: HTMLElement): boolean[] => ['::before', '::after'].map((end) => getComputedStyle(note, end).opacity === '1');

  it('lies at each end the note scrolls on past, and at none of a note shown whole', async () => {
    const one = await opened(LONG);
    const note = part(one, '.asi-reader-note');
    const seen = [shadows(note)];
    for (const top of [200, note.scrollHeight]) {
      note.scrollTop = top;
      await settle();
      seen.push(shadows(note));
    }
    act(() => one.job.reader.edit({ type: 'noteHighlight', id: 'h', note: 'Bones in the moss' }));
    await settle();
    expect([...seen, shadows(note)]).toEqual([[false, true], [true, true], [true, false], [false, false]]);
  });
});

describe('the size of a highlight\'s note', () => {
  it('has room for a long line and many of them where the view does, and shows no scrollbar but Atlas\'s', async () => {
    const one = await opened(LONG);
    const note = part(one, '.asi-reader-note');
    const [left, top, right, bottom] = box(part(one, '.asi-reader-note__field'));
    await page.screenshot({ path: '__screenshots__/note-size.png' });
    expect([Math.round(right - left), note.clientHeight, bottom - top > note.clientHeight, note.offsetWidth - note.clientWidth]).toEqual([360, 320, true, 0]);
  });

  it('shrinks to stay whole inside a small view, still scrolling', async () => {
    const one = await opened(LONG, { width: 420, height: 380 });
    const view = box(part(one, '.asi-book-spread'));
    const popover = box(part(one, '.asi-reader-popover'));
    const note = part(one, '.asi-reader-note');
    await page.screenshot({ path: '__screenshots__/note-size-small.png' });
    expect([
      popover[0] >= view[0] && popover[1] >= view[1] && popover[2] <= view[2] && popover[3] <= view[3],
      note.clientHeight > 60, note.scrollHeight > note.clientHeight,
    ]).toEqual([true, true, true]);
  });
});
