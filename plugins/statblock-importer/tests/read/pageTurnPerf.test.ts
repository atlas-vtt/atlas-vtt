// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import '../support/obsidianDom';
import type { Rect } from '../../src/geometry/rect';
import { applyPageTone } from '../../src/read/pageTone';
import { pageTurnOf, type TurnView } from '../../src/read/pageTurn';
import type { ReaderLine, ReaderPage as ReaderPageData } from '../../src/read/readerTypes';
import { BitmapCanvas } from '../../src/ui/common/BitmapCanvas';
import { drawTonedBitmap, tonedBitmapSource } from '../../src/ui/common/drawTonedBitmap';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { leafView } from '../../src/ui/read/leafDepth';
import { castFrames } from '../../src/ui/read/leafFrames';
import { pageMarks, paintMarks } from '../../src/ui/read/leafMarks';
import { leafPlan, type SlotGeometry } from '../../src/ui/read/leafPlan';
import { turnLeaf } from '../../src/ui/read/leafTurn';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { PageTurnProvider } from '../../src/ui/read/PageTurnContext';
import { ReaderProvider } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { ReaderPage } from '../../src/ui/read/ReaderPage';
import { SpreadView, type PageSlot } from '../../src/ui/read/SpreadView';
import { layoutLine } from '../../src/ui/read/textLayout';
import { usePageArtRects } from '../../src/ui/read/usePageArtRects';
import { usePageRender } from '../../src/ui/read/useScanRender';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import type { PageBitmap } from '../../src/worker/protocol';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from './readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function makeParchmentPage(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 248;
    rgba[i + 1] = 243;
    rgba[i + 2] = 230;
    rgba[i + 3] = 255;
  }
  for (let y = 80; y < height - 80; y += 22) {
    for (let x = 70; x < width / 2 - 30; x++) {
      if ((x & 7) < 5) {
        const at = (y * width + x) * 4;
        rgba[at] = 32;
        rgba[at + 1] = 28;
        rgba[at + 2] = 24;
      }
    }
    for (let x = width / 2 + 30; x < width - 70; x++) {
      if ((x & 7) < 5) {
        const at = (y * width + x) * 4;
        rgba[at] = 32;
        rgba[at + 1] = 28;
        rgba[at + 2] = 24;
      }
    }
  }
  for (let y = 40; y < 64; y++) {
    for (let x = 70; x < 420; x++) {
      const at = (y * width + x) * 4;
      rgba[at] = 135;
      rgba[at + 1] = 28;
      rgba[at + 2] = 24;
    }
  }
  for (let y = 100; y < 400; y++) {
    for (let x = width - 380; x < width - 80; x++) {
      const at = (y * width + x) * 4;
      rgba[at] = 40 + ((x * 3) & 127);
      rgba[at + 1] = 110 + ((y * 2) & 63);
      rgba[at + 2] = 65;
    }
  }
  for (let y = height - 420; y < height - 160; y++) {
    for (let x = width - 360; x < width - 120; x++) {
      const at = (y * width + x) * 4;
      rgba[at] = 185;
      rgba[at + 1] = 52;
      rgba[at + 2] = 40;
    }
  }
  return rgba;
}

function makeDenseLines(count: number): ReaderLine[] {
  const sample = 'The ancient red dragon exhales fire in a 90-foot cone. Each creature in that area must make a DC 24 Dexterity saving throw.';
  const lines: ReaderLine[] = [];
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const top = 60 + i * 11;
    const boxes: number[] = [];
    for (let c = 0; c < sample.length; c++) {
      boxes.push(54 + c * 4.2, top, 54 + (c + 1) * 4.2, top + 9.5);
    }
    lines.push({ text: sample, first: offset, boxes, box: [54, top, 54 + sample.length * 4.2, top + 9.5], dir: [1, 0] });
    offset += sample.length + 1;
  }
  return lines;
}

function fakeBitmap(width: number, height: number): PageBitmap {
  return { width, height, bitmap: { width, height, close: () => undefined } as unknown as ImageBitmap, rgba: null };
}

function StubPage({ page, scale, base, deferRenderMs, slotFallback }: PageSlot): React.JSX.Element {
  const bitmap = usePageRender(page, scale, base, deferRenderMs, slotFallback)?.bitmap ?? null;
  return React.createElement(BitmapCanvas, { bitmap, className: 'asi-book-page__canvas' });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  Reflect.deleteProperty(HTMLElement.prototype, 'win');
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

describe('page turn and reader performance invariants', () => {
  it('reuses cached castFrames and pools strip canvases across consecutive leaf turns', () => {
    const drawImage = vi.fn();
    let canvasesCreated = 0;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      if (tag.toLowerCase() === 'canvas') canvasesCreated++;
      return origCreate(tag, options);
    }) as typeof document.createElement);
    const origCreateNS = document.createElementNS.bind(document);
    vi.spyOn(document, 'createElementNS').mockImplementation(((ns: string | null, tag: string, options?: ElementCreationOptions) => {
      if (tag.toLowerCase() === 'canvas') canvasesCreated++;
      return origCreateNS(ns, tag, options);
    }) as typeof document.createElementNS);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      save: () => undefined,
      restore: () => undefined,
      scale: () => undefined,
      translate: () => undefined,
    } as unknown as CanvasRenderingContext2D);
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: () => ({ onfinish: null, finished: new Promise(() => undefined), cancel: () => undefined }),
    });

    const book = {};
    const geometry: SlotGeometry = { slotWidth: 420, slotHeight: 560, spine: 2, pageSize: () => ({ width: 420, height: 544 }) };
    const before: TurnView = { book, pageCount: 20, layout: 'spread', firstPagePaired: false, view: 1, zoom: 1, moved: 'step' };
    const after: TurnView = { book, pageCount: 20, layout: 'spread', firstPagePaired: false, view: 2, zoom: 1, moved: 'step' };
    const turn = pageTurnOf(before, after)!;
    const plan = leafPlan(turn, geometry);
    const view = leafView({ above: 200, below: 200, left: 200, right: 200 }, plan);

    const f1 = castFrames(plan, 0, plan.shadowAt0!, view);
    const f2 = castFrames(plan, 0, plan.shadowAt0!, view);
    expect(f2).toBe(f1);

    const host = document.body.appendChild(document.createElement('div'));
    const bitmaps = new Map<number, PageBitmap>([
      [plan.faceAt0.page!, fakeBitmap(840, 1088)],
      [plan.faceAt180!.page!, fakeBitmap(840, 1088)],
      [plan.under!.page, fakeBitmap(840, 1088)],
    ]);

    const first = turnLeaf(host, plan, bitmaps, () => undefined);
    const afterFirst = canvasesCreated;
    first.end();
    for (let i = 0; i < 8; i++) {
      const next = turnLeaf(host, plan, bitmaps, () => undefined);
      next.end();
    }
    expect(afterFirst).toBeGreaterThan(0);
    expect(canvasesCreated).toBe(afterFirst);
  });

  it('skips resolving highlight CSS colours when painting a page with only a bookmark ribbon', () => {
    vi.stubGlobal('Path2D', class {
      constructor(readonly path?: string) {}
    });
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 800;
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    };
    vi.spyOn(canvas, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const marks = pageMarks({ highlights: [], bookmarks: [2] }, 2, { width: 600, height: 800 }, { layout: 'spread', firstPagePaired: false });
    expect(marks?.ribbon).not.toBeNull();
    const resolveColours = vi.fn(() => ({ yellow: '#ff0', green: '#0f0', blue: '#00f', pink: '#f0f', purple: '#808' }));
    paintMarks(canvas, marks!, resolveColours, 0, 1);
    expect(resolveColours).not.toHaveBeenCalled();
  });

  it('tints Sepia ImageBitmaps on GPU without getImageData readback and reuses the cached canvas', () => {
    const ops: string[] = [];
    const getImageData = vi.fn();
    let createdOffscreens = 0;
    vi.stubGlobal('OffscreenCanvas', class FakeOffscreen {
      constructor(readonly width: number, readonly height: number) {
        createdOffscreens++;
      }
      getContext(): object {
        let gco = 'source-over';
        return {
          get globalCompositeOperation() { return gco; },
          set globalCompositeOperation(v: string) { gco = v; ops.push(v); },
          fillStyle: '',
          drawImage: vi.fn(),
          fillRect: vi.fn(),
          getImageData,
        };
      }
    });
    const target = document.createElement('canvas');
    const targetDraw = vi.fn();
    vi.spyOn(target, 'getContext').mockReturnValue({ drawImage: targetDraw } as unknown as CanvasRenderingContext2D);

    const bmp = fakeBitmap(800, 1000);
    expect(drawTonedBitmap(target, bmp, 'sepia')).toBe(true);
    const source = tonedBitmapSource(bmp, 'sepia');
    expect(source).not.toBeNull();
    expect(drawTonedBitmap(target, bmp, 'sepia')).toBe(true);
    expect(getImageData).not.toHaveBeenCalled();
    expect(ops).toContain('multiply');
    expect(ops).toContain('lighter');
    expect(createdOffscreens).toBe(1);
    expect(targetDraw).toHaveBeenCalledTimes(2);
  });

  it('keeps aligned Int32Array tone output identical to unaligned byte-loop output', () => {
    const w = 64;
    const h = 64;
    const aligned = makeParchmentPage(w, h);
    // Offset by 1 byte inside a larger ArrayBuffer to exercise the byte-loop fallback path.
    const raw = new ArrayBuffer(aligned.byteLength + 4);
    const unaligned = new Uint8ClampedArray(raw, 1, aligned.byteLength);
    unaligned.set(aligned);

    expect(applyPageTone(aligned, w, h, 'sepia')).toEqual(applyPageTone(unaligned, w, h, 'sepia'));
    expect(applyPageTone(aligned, w, h, 'dark')).toEqual(applyPageTone(unaligned, w, h, 'dark'));
  });

  it('skips redundant BitmapCanvas repaints and avoids getBoundingClientRect on pointermove without highlights', async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.stubGlobal('createEl', (tag: string) => document.createElement(tag));

    const bmp = fakeBitmap(600, 800);
    const data: ReaderPageData = { lines: makeDenseLines(5), links: [], toPage: null };
    const readerPageSpy = vi.fn(() => Promise.resolve(data));
    const reader = { page: readerPageSpy, store: createStore(() => ({ highlights: [] })) };
    const document_ = {
      pageSize: () => ({ width: 600, height: 800 }),
      cachedPageImage: () => bmp,
      pageImage: () => Promise.resolve(bmp),
    };
    const { session } = sessionStandIn({ reader, document: document_ }, { extracted: false });
    const value = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const page = React.createElement(ReaderPage, { page: 0, width: 300, height: 400, scale: 1, base: 1, onEmptyPress: () => undefined });

    await act(async () => {
      root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ReaderProvider, { value, children: page }) }));
      await Promise.resolve();
    });
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(readerPageSpy).toHaveBeenCalledTimes(1);

    const element = host.querySelector<HTMLElement>('.asi-reader-page')!;
    const rectSpy = vi.spyOn(element, 'getBoundingClientRect');

    act(() => {
      element.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
      for (let i = 0; i < 20; i++) {
        element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 50 + i, clientY: 50 }));
      }
      element.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
    });

    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(readerPageSpy).toHaveBeenCalledTimes(1);
    expect(rectSpy).toHaveBeenCalledTimes(0);

    act(() => root.unmount());
  });

  it('keeps slot canvases mounted across rapid page flips without recreating DOM or redrawing identical fallback', () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
    Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: () => ({ onfinish: null, finished: new Promise(() => undefined), cancel: () => undefined }),
    });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      disconnect(): void {}
    });

    const pages = 60;
    const bitmaps = new Map<number, PageBitmap>([[1, fakeBitmap(600, 800)], [2, fakeBitmap(600, 800)]]);
    const { session } = sessionStandIn({
      document: {
        info: { pageCount: pages },
        pageSize: () => ({ width: 600, height: 800 }),
        cachedPageImage: (at: number) => bitmaps.get(at) ?? null,
        pageImage: () => new Promise<PageBitmap>(() => undefined),
      },
      reader: memoryReader(bookPdf('b'.repeat(64), 'RPG.pdf', pages)),
    });

    let send!: (action: ViewerAction) => void;
    function Book(): React.JSX.Element {
      const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(1, 'spread'));
      send = dispatch;
      const spread = React.createElement(SpreadView, { renderPage: (slot) => React.createElement(StubPage, slot) });
      return React.createElement(
        PagesProvider,
        { value: { viewer, dispatch }, children: React.createElement(PageTurnProvider, { value: { animate: false, sounds: null }, children: spread }) },
      );
    }

    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(Book) })));

    const initialCanvases = [...host.querySelectorAll('canvas')];
    expect(initialCanvases).toHaveLength(2);
    expect(initialCanvases.every((c) => c.dataset.drawn === 'true')).toBe(true);
    expect(drawImage).toHaveBeenCalledTimes(2);

    for (let step = 0; step < 15; step++) {
      act(() => send({ type: 'step', step: 1, pageCount: pages }));
    }
    const afterCanvases = [...host.querySelectorAll('canvas')];
    expect(afterCanvases).toEqual(initialCanvases);
    expect(afterCanvases.every((c) => c.dataset.drawn === 'true')).toBe(true);
    expect(drawImage).toHaveBeenCalledTimes(2);

    act(() => root.unmount());
  });

  it('defers dark-mode imageDraws requests while rapidly scrubbing past intermediate pages', () => {
    vi.useFakeTimers();
    const asked: number[] = [];
    const doc = {
      imageDraws: (page: number) => {
        asked.push(page);
        return Promise.resolve([]);
      },
      pageSize: () => ({ width: 600, height: 800 }),
    };

    function Probe({ page }: { page: number }): React.JSX.Element {
      usePageArtRects(doc, page, true, 95);
      return React.createElement('div');
    }

    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(React.createElement(Probe, { page: 0 })));
    vi.advanceTimersByTime(40);
    act(() => root.render(React.createElement(Probe, { page: 1 })));
    vi.advanceTimersByTime(40);
    act(() => root.render(React.createElement(Probe, { page: 2 })));
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(asked).toEqual([2]);
    act(() => root.unmount());
  });

  it('avoids getBoundingClientRect during non-zoomed wheel events and pixel-mode zoomed wheel pans', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1600);
    Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      disconnect(): void {}
    });

    const { session } = sessionStandIn({
      document: {
        info: { pageCount: 10 },
        pageSize: () => ({ width: 600, height: 800 }),
        cachedPageImage: () => null,
        pageImage: () => new Promise<PageBitmap>(() => undefined),
      },
      reader: memoryReader(bookPdf('c'.repeat(64), 'Zoom.pdf', 10)),
    });

    let send!: (action: ViewerAction) => void;
    function Book(): React.JSX.Element {
      const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(1, 'spread'));
      send = dispatch;
      const spread = React.createElement(SpreadView, { renderPage: () => React.createElement('div', { className: 'asi-book-page' }) });
      return React.createElement(
        PagesProvider,
        { value: { viewer, dispatch }, children: React.createElement(PageTurnProvider, { value: { animate: false, sounds: null }, children: spread }) },
      );
    }

    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(Book) })));

    const spreadEl = host.querySelector<HTMLElement>('.asi-book-spread')!;
    const rectSpy = vi.spyOn(spreadEl, 'getBoundingClientRect');

    act(() => {
      for (let i = 0; i < 10; i++) {
        spreadEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 2, deltaMode: 0, bubbles: true, cancelable: true }));
      }
    });
    expect(rectSpy).toHaveBeenCalledTimes(0);

    act(() => send({ type: 'zoom', zoom: 2 }));
    rectSpy.mockClear();
    act(() => {
      for (let i = 0; i < 10; i++) {
        spreadEl.dispatchEvent(new WheelEvent('wheel', { deltaX: 4, deltaY: 8, deltaMode: 0, bubbles: true, cancelable: true }));
        spreadEl.dispatchEvent(new Event('scroll'));
      }
    });
    expect(rectSpy).toHaveBeenCalledTimes(0);

    act(() => root.unmount());
  });

  it.runIf(process.env.BENCH === '1')('measures microbenchmark timings for tone transforms and text layout', () => {
    const w = 1200;
    const h = 1600;
    const parchment = makeParchmentPage(w, h);
    const artRegionsList: readonly Rect[] = [
      [w - 380, 100, w - 80, 400],
      [w - 380, h - 440, w - 100, h - 140],
    ];

    const time = (fn: () => void, runs: number): number => {
      fn();
      const start = performance.now();
      for (let i = 0; i < runs; i++) fn();
      return (performance.now() - start) / runs;
    };

    let lastLen = 0;
    const sepiaMs = time(() => { lastLen = applyPageTone(parchment, w, h, 'sepia').length; }, 5);
    const darkTextMs = time(() => { lastLen = applyPageTone(parchment, w, h, 'dark', { width: w, height: h }, []).length; }, 5);
    const darkArtMs = time(() => { lastLen = applyPageTone(parchment, w, h, 'dark', { width: w, height: h }, artRegionsList).length; }, 3);

    const dense = makeDenseLines(90);
    const measure = (text: string): number => text.length * 48;
    let spanCount = 0;
    const layoutMs = time(() => {
      spanCount = 0;
      for (const line of dense) spanCount += layoutLine(line, measure).length;
    }, 20);

    const book = {};
    const geometry: SlotGeometry = { slotWidth: 420, slotHeight: 560, spine: 2, pageSize: () => ({ width: 420, height: 544 }) };
    const plan = leafPlan(pageTurnOf({ book, pageCount: 20, layout: 'spread', firstPagePaired: false, view: 1, zoom: 1, moved: 'step' }, { book, pageCount: 20, layout: 'spread', firstPagePaired: false, view: 2, zoom: 1, moved: 'step' })!, geometry);
    const view = leafView({ above: 200, below: 200, left: 200, right: 200 }, plan);
    const castMs = time(() => {
      for (let i = 0; i < 100; i++) {
        castFrames(plan, 0, plan.shadowAt0!, view);
        castFrames(plan, 180, plan.shadowAt180!, view);
      }
    }, 10);

    expect(lastLen).toBe(w * h * 4);
    expect(spanCount).toBeGreaterThanOrEqual(90);
    console.info(JSON.stringify({
      sepiaMs: Number(sepiaMs.toFixed(2)),
      darkTextMs: Number(darkTextMs.toFixed(2)),
      darkArtMs: Number(darkArtMs.toFixed(2)),
      layoutMs: Number(layoutMs.toFixed(3)),
      cast100TurnsMs: Number(castMs.toFixed(3)),
    }));
  });
});
