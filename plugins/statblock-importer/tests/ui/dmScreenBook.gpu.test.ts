import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/importer.scss';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { PlaceInbox } from '../../src/read/placeInbox';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { panelOf } from '../support/panelStandIn';
import { screenStage, type ScreenStage } from '../support/screenStage';

/**
 * A book in Atlas's DM screen with the plugin's PDF worker and MuPDF: one page in a narrow box and two in a wide one,
 * drawn as the book's panel draws the same page at the same size, on screen soon at the first showing and at once at
 * the next, and nothing of it left once it is taken away.
 */

let stage: ScreenStage | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  // MuPDF is ready before the first book opens, as the plugin's spare worker has it ready; its wasm is handed to it as the
  // plugin hands it to its workers.
  const wasm = Uint8Array.from(atob(await commands.readFile('node_modules/mupdf/dist/mupdf-wasm.wasm', 'base64')), (char) => char.charCodeAt(0));
  const compiled = await WebAssembly.compile(wasm);
  provideWasmModule(() => Promise.resolve(compiled));
  // The worker's bundle evaluates MuPDF as it starts; here it is evaluated now.
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await stage?.dispose();
  stage = null;
});

const drawnIn = (host: Element): HTMLCanvasElement[] => [...host.querySelectorAll<HTMLCanvasElement>('.asi-reader-page canvas[data-drawn]')];

/** Milliseconds from now until `count` pages are drawn in `host`. */
async function untilDrawn(host: Element, count: number, from = performance.now()): Promise<number> {
  for (let tries = 0; tries < 1000 && drawnIn(host).length < count; tries++) await act(async () => new Promise((done) => requestAnimationFrame(() => done(undefined))));
  if (drawnIn(host).length < count) throw new Error(`${drawnIn(host).length} pages drawn of ${count}`);
  return performance.now() - from;
}

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The pixels of a canvas, read back. */
function pixelsOf(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const copy = new OffscreenCanvas(canvas.width, canvas.height);
  const context = copy.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(canvas, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

describe('a book in Atlas\'s DM screen', () => {
  it('shows one page where two do not fit and two where they do, fitted to its box', async () => {
    stage = await screenStage();
    const { pane: _narrow, host: narrow } = stage.pane(520, 700);
    let remove: () => void = () => undefined;
    act(() => {
      remove = stage!.screens.show(stage!.sha256, narrow);
    });
    await untilDrawn(narrow, 1);
    await settle();
    act(() => stage!.job()?.reader.edit({ type: 'view', page: 1 }));
    act(() => remove());
    const { host: wide } = stage.pane(900, 700);
    act(() => {
      remove = stage!.screens.show(stage!.sha256, wide);
    });
    await untilDrawn(wide, 2);
    const room = wide.querySelector('.asi-book-spread')?.getBoundingClientRect();
    const pages = [...wide.querySelectorAll('.asi-reader-page')].map((each) => each.getBoundingClientRect());
    expect([narrow.querySelectorAll('.asi-reader-page').length, pages.length]).toEqual([0, 2]);
    // Fitted: as wide as the room, or as tall.
    const [width, height] = [Math.max(...pages.map((each) => each.right)) - Math.min(...pages.map((each) => each.left)), Math.max(...pages.map((each) => each.bottom)) - Math.min(...pages.map((each) => each.top))];
    expect(width > (room?.width ?? 0) * 0.95 || height > (room?.height ?? 0) * 0.95).toBe(true);
  });

  it('draws a page as the book\'s panel draws it at the same size', async () => {
    stage = await screenStage();
    // Two pages beside the side panel, in the screen's box and in a panel over the whole of a box as wide.
    const { host } = stage.pane(900, 700);
    let remove: () => void = () => undefined;
    act(() => {
      remove = stage!.screens.show(stage!.sha256, host);
    });
    await untilDrawn(host, 1);
    const job = stage.job();
    if (!job) throw new Error('no book');
    // Left on its second page, the book opens there in both.
    act(() => remove());
    act(() => job.reader.edit({ type: 'view', page: 1 }));
    act(() => void stage!.screens.show(stage!.sha256, host));
    await untilDrawn(host, 2);
    const box = document.body.appendChild(document.createElement('div'));
    box.className = 'asi-importer';
    box.setAttribute('data-atlas-panel', 'full');
    box.style.cssText = 'position: fixed; left: 0; top: 0; width: 900px; height: 800px; --input-height: 30px; font: 13px sans-serif';
    const root = createRoot(box);
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job, { settings: stage!.settings, keys: new ScanKeys() }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
    // Its top row takes room the screen's box has not: the box grows by as much, so both spreads have one room.
    for (let fit = 0; fit < 3; fit++) {
      await settle(300);
      const spread = box.querySelector('.asi-book-spread')?.getBoundingClientRect();
      const wanted = host.querySelector('.asi-book-spread')?.getBoundingClientRect();
      box.style.height = `${box.getBoundingClientRect().height - ((spread?.height ?? 0) - (wanted?.height ?? 0))}px`;
    }
    await untilDrawn(box, 2);
    await settle(800);
    const canvas = (root_: Element): HTMLCanvasElement | null => root_.querySelector<HTMLCanvasElement>('[data-reader-page="1"] canvas[data-drawn]');
    const [shown, panel] = [canvas(host), canvas(box)];
    if (!shown || !panel) throw new Error('no page');
    expect([shown.width, shown.height]).toEqual([panel.width, panel.height]);
    const [a, b] = [pixelsOf(shown), pixelsOf(panel)];
    expect(a.every((value, at) => value === b[at])).toBe(true);
    act(() => root.unmount());
    box.remove();
  });

  it('is on screen soon at the first showing and at once at the next, and leaves nothing once taken away', async () => {
    stage = await screenStage();
    const { host } = stage.pane(520, 700);
    // Every listener added to the window or the document and not taken off again; one taken off that was never added
    // (a tooltip's library takes off what it may have added) is none.
    const held = new Map<string, Set<unknown>>();
    const count = (target: EventTarget, name: string): (() => void) => {
      const [add, drop] = [target.addEventListener, target.removeEventListener];
      target.addEventListener = function (...args: Parameters<EventTarget['addEventListener']>) {
        const key = `${name} ${args[0]}`;
        held.set(key, (held.get(key) ?? new Set()).add(args[1]));
        return Reflect.apply(add, this, args);
      };
      target.removeEventListener = function (...args: Parameters<EventTarget['removeEventListener']>) {
        held.get(`${name} ${args[0]}`)?.delete(args[1]);
        return Reflect.apply(drop, this, args);
      };
      return () => Object.assign(target, { addEventListener: add, removeEventListener: drop });
    };
    const uncount: (() => void)[] = [count(window, 'window'), count(document, 'document')];
    const times: number[] = [];
    for (let showing = 0; showing < 3; showing++) {
      const started = performance.now();
      let remove: () => void = () => undefined;
      act(() => {
        remove = stage!.screens.show(stage!.sha256, host);
      });
      times.push(await untilDrawn(host, 1, started));
      await settle();
      act(() => remove());
      await settle();
      // React listens on a box it rendered into once and for good; what the book adds there is counted from the next showing.
      if (showing === 0) uncount.push(count(host, 'box'));
    }
    uncount.forEach((each) => each());
    const [cold = 0, ...warm] = times;
    // The times, for the eye (the screenshots' folder is not kept in the repository).
    await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/dm-screen-times.txt', `first page drawn: cold ${Math.round(cold)} ms, warm ${warm.map(Math.round).join(', ')} ms`);
    expect([host.childNodes.length, host.className, document.querySelectorAll('.asi-portal').length, stage.workers.pending()]).toEqual([0, '', 0, 0]);
    expect([...held].filter(([, left]) => left.size > 0).map(([key]) => key)).toEqual([]);
    expect(Math.max(...warm)).toBeLessThan(100);
  });
});
