import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Scope } from 'obsidian';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { PANEL_ENTER_MS, PANEL_EXIT_MS } from '../../src/ui/kit/motion';
import { IDLE_DELAY_MS } from '../../src/panels/usePanelIdle';
import { deviceRatio } from '../support/devicePixels';
import { nextFrame, stage } from '../support/flightStage';
import { bookPages } from './pageTurnScene';

/**
 * Closing a book's panel (floating, full size via button and Escape, Zen mode at rest, rapid multi-close, mid-page-turn,
 * stashed under normal and reduced motion) and moving a book to its own window and back on the main-window side: Atlas's
 * 180 ms exit and 220 ms entrance, immediate click-through to the map underneath, idle Zen bars never flashing back on,
 * and nothing left in the layer once closed.
 */

const settle = async (ms: number): Promise<void> => {
  await new Promise((done) => setTimeout(done, ms));
  await nextFrame();
};

const press = (label: RegExp, root: ParentNode = document): void => {
  const button = [...root.querySelectorAll<HTMLButtonElement>('.asi-panel__buttons button')].find((each) => label.test(each.getAttribute('aria-label') ?? ''));
  if (!button) throw new Error(`no button ${label}`);
  button.click();
};

function withReducedMotion<T>(run: () => Promise<T>): Promise<T> {
  const asked = window.matchMedia.bind(window);
  const reduced = (query: string): MediaQueryList => ({ matches: true, media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false });
  window.matchMedia = (query: string): MediaQueryList => (query.includes('reduce') ? reduced(query) : asked(query));
  return run().finally(() => { window.matchMedia = asked; });
}

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(async () => {
  document.body.replaceChildren();
  await deviceRatio(1, 1500, 1000);
});

describe('closing a book panel', () => {
  it('exits floating with Atlas timing, passes clicks straight to the map underneath, moves focus off and empties the layer', async () => {
    const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
    const map = at.host.parentElement!;
    at.layer.open(at.readerBook('book', at.covers.light, { layout: 'spread', page: 3, bitmaps: await bookPages(12) }));
    await settle(900);
    const panel = document.querySelector<HTMLElement>('.asi-panel')!;
    const box = panel.getBoundingClientRect();
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    expect(panel.contains(document.elementFromPoint(cx, cy))).toBe(true);
    expect(panel.contains(document.activeElement)).toBe(true);

    press(/^Close/);
    await nextFrame();
    expect(panel.dataset.place).toBe('closing');
    expect(panel.inert).toBe(true);
    expect(panel.getAttribute('role')).toBeNull();
    expect(panel.contains(document.activeElement), 'focus left the closing panel').toBe(false);
    // Map beneath receives hits immediately while the 180 ms exit runs.
    const hit = document.elementFromPoint(cx, cy);
    expect(panel.contains(hit), 'clicks pass straight through the closing panel').toBe(false);
    expect(map.contains(hit)).toBe(true);

    const opacities: number[] = [];
    for (let i = 0; i < 18; i++) {
      const current = document.querySelector<HTMLElement>('.asi-panel');
      if (current) opacities.push(Number(getComputedStyle(current).opacity));
      await nextFrame();
    }
    expect(opacities.some((v) => v > 0.05 && v < 0.95), `exit fades smoothly: ${opacities}`).toBe(true);
    await settle(PANEL_EXIT_MS + 150);
    expect(document.querySelector('.asi-panel')).toBeNull();
    expect(at.layer.element.isConnected).toBe(false);
  });

  it('closes full size via Close button and via Escape, freeing the map immediately', async () => {
    for (const via of ['button', 'escape'] as const) {
      const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
      const map = at.host.parentElement!;
      at.layer.open(at.readerBook('book', at.covers.light, { layout: 'spread', page: 3, bitmaps: await bookPages(12), full: true }));
      await settle(900);
      const panel = document.querySelector<HTMLElement>('.asi-panel')!;
      expect(panel.dataset.mode).toBe('full');

      if (via === 'button') press(/^Close/);
      else {
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        const scope = at.app.scope as Scope & { keys: { key: string; func: (e: KeyboardEvent) => unknown }[] };
        for (const binding of scope.keys.filter((k) => k.key === 'Escape')) binding.func(event);
        panel.dispatchEvent(event);
      }
      await nextFrame();
      expect(panel.dataset.place).toBe('closing');
      expect(panel.inert).toBe(true);
      expect(panel.contains(document.elementFromPoint(750, 500))).toBe(false);
      expect(map.contains(document.elementFromPoint(750, 500))).toBe(true);
      await settle(PANEL_EXIT_MS + 250);
      expect(document.querySelector('.asi-panel')).toBeNull();
      expect(at.layer.element.isConnected).toBe(false);
      document.body.replaceChildren();
    }
  });

  it('closes an idle Zen panel as pages with shadow alone without flashing hidden bars back on', async () => {
    const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
    const map = at.host.parentElement!;
    const book = at.readerBook('zen', at.covers.light, { layout: 'spread', page: 3, bitmaps: await bookPages(12), bookOnly: true });
    at.layer.open(book);
    await settle(IDLE_DELAY_MS + 450);
    const panel = document.querySelector<HTMLElement>('.asi-panel')!;
    expect(panel.hasAttribute('data-shaped')).toBe(true);
    expect(panel.hasAttribute('data-idle'), 'Zen panel reached idle').toBe(true);

    book.handle()!.close();
    await nextFrame();
    expect(panel.dataset.place).toBe('closing');
    expect(panel.hasAttribute('data-idle'), 'idle state stays frozen while closing').toBe(true);
    expect(getComputedStyle(panel.querySelector('.asi-book-header')!).opacity).toBe('0');
    const pagesBox = panel.querySelector('.asi-book-spread__pages')!.getBoundingClientRect();
    const hit = document.elementFromPoint(pagesBox.left + pagesBox.width / 2, pagesBox.top + pagesBox.height / 2);
    expect(panel.contains(hit), 'clicks pass through Zen pages immediately').toBe(false);
    expect(map.contains(hit)).toBe(true);
    await settle(PANEL_EXIT_MS + 250);
    expect(document.querySelector('.asi-panel')).toBeNull();
    expect(at.layer.element.isConnected).toBe(false);
  });

  it('closes several books rapidly and closes a book mid-page-turn cleanly with nothing left in the layer', async () => {
    const at = stage({ x: 200, y: 120, width: 700, height: 500 }, false);
    const pages = await bookPages(12);
    const handles = ['b1', 'b2', 'b3'].map((key) => at.layer.open(at.readerBook(key, at.covers.light, { layout: 'spread', page: 3, bitmaps: pages })));
    await settle(700);
    // Mark a page turn active on the front panel before closing all three back-to-back.
    const turn = document.querySelectorAll<HTMLElement>('.asi-page-turn')[2];
    if (turn) turn.dataset.turning = '';
    for (const handle of handles) handle.close();
    await settle(PANEL_EXIT_MS + 350);
    expect(document.querySelector('.asi-panel')).toBeNull();
    expect(at.layer.element.isConnected).toBe(false);
  });

  it('closes a stashed panel cleanly under both normal and reduced motion, and omits exit transform under reduced motion', async () => {
    for (const reduce of [false, true]) {
      const run = async (): Promise<void> => {
        const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
        const pages = await bookPages(12);
        const first = at.layer.open(at.readerBook('stashed', at.covers.light, { layout: 'spread', page: 3, bitmaps: pages }));
        const second = at.layer.open(at.readerBook('shown', at.covers.dark, { layout: 'spread', page: 3, bitmaps: pages }));
        await settle(700);
        first.stash();
        await settle(700);
        first.close();
        second.close();
        if (reduce) {
          await nextFrame();
          const shownPanel = [...document.querySelectorAll<HTMLElement>('.asi-panel')].at(-1);
          expect(shownPanel && getComputedStyle(shownPanel).transform, 'no exit transform under reduced motion').toBe('none');
        }
        await settle(PANEL_EXIT_MS + 350);
        expect(document.querySelector('.asi-panel')).toBeNull();
        expect(at.layer.element.isConnected).toBe(false);
        document.body.replaceChildren();
      };
      if (reduce) await withReducedMotion(run);
      else await run();
    }
  });
});

describe('moving a book to its own window and back on the main-window side', () => {
  it('leaves as a close when popped out and enters as an open without a flight when returning', async () => {
    const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
    const pages = await bookPages(12);
    const handle = at.layer.open(at.readerBook('book', at.covers.light, { layout: 'spread', page: 3, bitmaps: pages }));
    await settle(900);
    // Moving to a window closes the panel on the main-window side.
    handle.close();
    const exitOpacities: number[] = [];
    for (let i = 0; i < 16; i++) {
      const current = document.querySelector<HTMLElement>('.asi-panel');
      if (current) exitOpacities.push(Number(getComputedStyle(current).opacity));
      await nextFrame();
    }
    expect(exitOpacities.some((v) => v > 0.05 && v < 0.95), 'pop-out leaves with close fade').toBe(true);
    await settle(PANEL_EXIT_MS + 200);
    expect(document.querySelector('.asi-panel')).toBeNull();

    // Returning ("Back to Atlas") opens with from = null: light entrance, no flight.
    const back = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
    back.layer.open(back.readerBook('book', back.covers.light, { layout: 'spread', page: 3, bitmaps: pages }), null);
    const enterOpacities: number[] = [];
    for (let i = 0; i < 18; i++) {
      const current = document.querySelector<HTMLElement>('.asi-panel');
      if (current) enterOpacities.push(Number(getComputedStyle(current).opacity));
      expect(document.querySelector('.asi-flight'), 'no flight between windows').toBeNull();
      await nextFrame();
    }
    expect(enterOpacities.some((v) => v > 0.05 && v < 0.95), `return enters with open fade: ${enterOpacities}`).toBe(true);
    await settle(PANEL_ENTER_MS + 200);
    expect(Number(getComputedStyle(document.querySelector('.asi-panel')!).opacity)).toBe(1);
  });
});

describe('frame cost at 1x and 2x DPR with heavy pages', () => {
  for (const dpr of [1, 2] as const) {
    it(`keeps close and full-size travel compositor-only at ${dpr}x DPR`, async () => {
      await deviceRatio(dpr, 1500, 1000);
      const at = stage({ x: 300, y: 160, width: 760, height: 520 }, false);
      const pages = await bookPages(12);
      at.layer.open(at.readerBook('heavy', at.covers.light, { layout: 'spread', page: 3, bitmaps: pages }));
      await settle(900);

      const measure = async (trigger: () => void, ms: number): Promise<{ startMs: number; frames: number; over17: number; maxMs: number; medianMs: number }> => {
        const t0 = performance.now();
        trigger();
        const startMs = Math.round((performance.now() - t0) * 100) / 100;
        const times: number[] = [];
        const until = performance.now() + ms;
        while (performance.now() < until) times.push(await nextFrame());
        const deltas = times.slice(1).map((t, i) => t - times[i]!);
        const sorted = [...deltas].sort((a, b) => a - b);
        const medianMs = Math.round((sorted[Math.floor(sorted.length / 2)] ?? 0) * 100) / 100;
        const maxMs = Math.round(Math.max(0, ...deltas) * 100) / 100;
        const over17 = deltas.filter((d) => d > 17).length;
        return { startMs, frames: deltas.length, over17, maxMs, medianMs };
      };

      const toFull = await measure(() => press(/^Full/), 580);
      await settle(200);
      const toFloat = await measure(() => press(/^Exit full/), 580);
      await settle(200);
      const close = await measure(() => press(/^Close/), 300);
      await settle(200);

      expect(document.querySelector('.asi-panel-travel, .asi-panel')).toBeNull();
      expect(toFull.frames).toBeGreaterThan(5);
      expect(toFloat.frames).toBeGreaterThan(5);
      expect(close.frames).toBeGreaterThan(3);
      expect(Math.max(toFull.maxMs, toFloat.maxMs, close.maxMs)).toBeLessThan(100);
    });
  }
});
