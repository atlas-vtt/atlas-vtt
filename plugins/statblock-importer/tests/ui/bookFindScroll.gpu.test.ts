import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { WORDS } from '../support/searchBook';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The list of a word found on thousands of lines, in the real panel in Chromium: scrolled a screenful of rows a
 * frame, every frame draws its rows within a frame's time, and a character typed while it shows blocks the page for
 * no long task. What was measured is written beside the screenshots.
 */

/** A frame at 60 a second. */
const FRAME_MS = 16.7;
const FRAMES = 150;
const PASSES = 5;

let book: ToolBook | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  pdf = await readySearchPdf();
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
/** A task after the frame under way was drawn: the main thread is free again. */
const afterFrame = (): Promise<void> => new Promise((done) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    done();
  };
  channel.port2.postMessage(null);
});

interface Pass {
  /** The longest the main thread took over one frame: its scroll, React's rows, layout and paint. */
  readonly work: number;
  /** The longest time from one frame to the next. */
  readonly interval: number;
  /** Frames in which no row stood in the middle of the list. */
  readonly blank: number;
  /** How many different rows stood first in view over the pass. */
  readonly firstRows: number;
}

async function scrollPass(list: HTMLElement, by: number): Promise<Pass> {
  const middle = list.getBoundingClientRect();
  let [work, interval, blank, last] = [0, 0, 0, await frame()];
  const firsts = new Set<string>();
  for (let at = 0; at < FRAMES; at++) {
    const now = await frame();
    const started = performance.now();
    interval = Math.max(interval, now - last);
    last = now;
    const row = document.elementFromPoint(middle.left + middle.width / 2, middle.top + middle.height / 2)?.closest<HTMLElement>('.asi-book-find__row');
    if (!row) blank++;
    else firsts.add(row.dataset.index ?? '');
    list.scrollTop += by;
    await afterFrame();
    work = Math.max(work, performance.now() - started);
  }
  return { work, interval, blank, firstRows: firsts.size };
}

describe('a list of thousands of results in Chromium', () => {
  it('scrolls with every frame drawn within a frame\'s time, and takes a typed character with no long task', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    const opened = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, theme: 'dark', page: 3 });
    book = opened;
    await typeSearch(opened.host, WORDS.common, 900);
    const list = opened.host.querySelector<HTMLElement>('.asi-book-find__list');
    const count = opened.host.querySelector('.asi-book-find__count')?.textContent ?? '';
    const total = Number(/of ([\d,.]+)/.exec(count)?.[1]?.replace(/\D/g, ''));
    if (!list) throw new Error('no list');
    expect(total).toBeGreaterThanOrEqual(5000);
    expect(list.scrollHeight).toBeGreaterThan(total * 30);

    // One pass to warm the rows' code, unreported; then down and up by a screenful of rows a frame.
    await scrollPass(list, 400);
    const passes: Pass[] = [];
    for (let at = 0; at < PASSES; at++) passes.push(await scrollPass(list, at % 2 === 0 ? 420 : -420));
    const mounted = list.querySelectorAll('.asi-book-find__row').length;

    const long: number[] = [];
    const keys: number[] = [];
    const tasks = new PerformanceObserver((entries) => long.push(...entries.getEntries().map((entry) => entry.duration)));
    tasks.observe({ type: 'longtask', buffered: false });
    const events = new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries() as PerformanceEventTiming[]) if (entry.name === 'keydown' || entry.name === 'input') keys.push(entry.processingEnd - entry.processingStart);
    });
    events.observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
    let typedFrame = 0;
    let watching = true;
    void (async () => {
      let last = await frame();
      while (watching) {
        const now = await frame();
        typedFrame = Math.max(typedFrame, now - last);
        last = now;
      }
    })();
    // A character more, with the list of thousands shown; then it taken back, which brings the thousands again.
    await userEvent.keyboard('s');
    await settle(700);
    const narrowed = opened.host.querySelector('.asi-book-find__count')?.textContent ?? '';
    await userEvent.keyboard('{Backspace}');
    await settle(700);
    watching = false;
    tasks.disconnect();
    events.disconnect();

    const report = { total, mounted, passes, typing: { longTasks: long, keyHandling: keys, longestFrame: typedFrame, narrowed, back: opened.host.querySelector('.asi-book-find__count')?.textContent } };
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/find-scroll.json', JSON.stringify(report, null, 1)).catch(() => undefined);

    expect(mounted).toBeLessThan(80);
    for (const pass of passes) {
      expect(pass.blank).toBe(0);
      expect(pass.firstRows).toBeGreaterThan(FRAMES * 0.8);
      expect(pass.work).toBeLessThan(FRAME_MS);
    }
    expect(narrowed).not.toBe(count);
    expect(report.typing.back).toBe(count);
    expect(long).toEqual([]);
    expect(Math.max(0, ...keys)).toBeLessThan(FRAME_MS);
  }));
});
