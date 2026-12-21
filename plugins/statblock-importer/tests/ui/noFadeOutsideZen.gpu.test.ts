import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PanelHandle } from '../../src/panels/LayerPanel';
import { stage, type Stage } from '../support/flightStage';

/**
 * A book's panel outside Zen mode in the real panel layer, under a real pointer that leaves it for two seconds: its top
 * row, its reader's bar, its side panel and the panel's buttons stay at full opacity and take presses, in every place a
 * panel comes to. In Zen mode they rest, which shows the test sees a fade where there is one.
 */

const AWAY_MS = 2000;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

/** The parts that rest in Zen mode, each by its opacity seen through every element around it and whether it takes a press where it is drawn. */
function parts(frame: HTMLElement): Record<string, [number, boolean]> {
  const seen: Record<string, [number, boolean]> = {};
  for (const [name, selector] of [['header', '.asi-book-header'], ['bar', '.asi-reader-bar'], ['side', '.asi-reader-side'], ['buttons', '.asi-panel__buttons']] as const) {
    const element = frame.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`no ${name}`);
    let opacity = 1;
    for (let at: HTMLElement | null = element; at && at !== document.body; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
    const box = element.getBoundingClientRect();
    // At its middle: a panel's edges take the pointer for resizing, a band deep, whatever lies under them.
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    seen[name] = [Math.round(opacity * 100) / 100, hit !== null && (hit === element || element.contains(hit))];
  }
  return seen;
}

/** A book open in its floating panel, with a side panel and a bar to see; its frame and its handle once it stands. */
async function opened(at: Stage, bookOnly = false): Promise<{ frame: HTMLElement; handle: PanelHandle }> {
  const book = at.book('book', at.covers.light, { bookOnly });
  const mount = book.mount;
  at.layer.open({
    ...book,
    mount: (into, panel) => {
      const done = mount(into, panel);
      const bar = into.querySelector<HTMLElement>('.asi-reader-bar');
      if (bar) bar.innerHTML = '<button type="button" class="btn" style="width: 32px; height: 32px">1</button>';
      into.querySelector('.asi-reader__main')?.insertAdjacentHTML('afterbegin', '<aside class="asi-reader-side" data-atlas-panel-bar="side" style="width: 200px">Contents</aside>');
      into.querySelector('.asi-reader')?.setAttribute('data-side', '');
      return done;
    },
  });
  await wait(900);
  const frame = document.querySelector<HTMLElement>('.asi-panel');
  const handle = book.handle();
  if (!frame || !handle) throw new Error('no panel');
  return { frame, handle };
}

async function pointerAway(frame: HTMLElement): Promise<void> {
  await userEvent.hover(frame.querySelector<HTMLElement>('.asi-book-page')!);
  await wait(200);
  // Beside Atlas's view, where Obsidian's sidebar is: a full panel covers the view alone.
  await userEvent.hover(document.body, { position: { x: 10, y: 990 } });
  await wait(AWAY_MS);
}

const FULL: Record<string, [number, boolean]> = { header: [1, true], bar: [1, true], side: [1, true], buttons: [1, true] };

const STATES: readonly (readonly [string, (at: Stage) => Promise<HTMLElement>])[] = [
  ['floating', async (at) => (await opened(at)).frame],
  ['just opened', async (at) => {
    const book = at.book('book', at.covers.light);
    at.layer.open(book);
    const frame = document.querySelector<HTMLElement>('.asi-panel')!;
    frame.querySelector('.asi-reader__main')?.insertAdjacentHTML('afterbegin', '<aside class="asi-reader-side" data-atlas-panel-bar="side" style="width: 200px">Contents</aside>');
    frame.querySelector('.asi-reader-bar')!.innerHTML = '<button type="button" class="btn" style="width: 32px; height: 32px">1</button>';
    return frame;
  }],
  ['full', async (at) => {
    at.host.style.left = '120px';
    const { frame, handle } = await opened(at);
    handle.setMode('full');
    await wait(900);
    return frame;
  }],
  ['restored from the heap', async (at) => {
    const { handle } = await opened(at);
    handle.stash();
    await wait(1200);
    handle.show();
    await wait(1200);
    return document.querySelector<HTMLElement>('.asi-panel')!;
  }],
  ['after a tool widened it and gave the room back', async (at) => {
    const { frame, handle } = await opened(at);
    handle.widen(264, 'start');
    await wait(300);
    handle.widen(-264, 'start');
    await wait(300);
    return frame;
  }],
  ['after leaving Zen mode', async (at) => {
    const { frame, handle } = await opened(at, true);
    handle.setShape(null);
    await wait(900);
    return frame;
  }],
];

describe('a book\'s panel outside Zen mode with the pointer away', () => {
  for (const [name, place] of STATES) {
    it(`keeps its rows, its side panel and its buttons, ${name}`, async () => {
      const frame = await place(stage({ x: 200, y: 80, width: 1000, height: 700 }, false));
      await pointerAway(frame);
      expect(parts(frame)).toEqual(FULL);
    });
  }

  it('keeps them in a narrow panel', async () => {
    const at = stage({ x: 200, y: 80, width: 534, height: 640 }, false);
    const { frame } = await opened(at);
    await pointerAway(frame);
    expect(parts(frame)).toEqual(FULL);
  });

  it('lets them rest in Zen mode', async () => {
    const { frame } = await opened(stage({ x: 200, y: 80, width: 1000, height: 700 }, false), true);
    await pointerAway(frame);
    expect(Object.values(parts(frame)).map(([opacity, takes]) => [opacity, takes])).toEqual([[0, false], [0, false], [0, false], [0, false]]);
  });
});
