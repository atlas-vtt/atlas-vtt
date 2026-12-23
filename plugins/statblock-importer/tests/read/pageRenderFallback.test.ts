// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import type { BookSession } from '../../src/book/BookSession';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { BitmapCanvas } from '../../src/ui/common/BitmapCanvas';
import { ReaderPage } from '../../src/ui/read/ReaderPage';
import { ReaderProvider } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { usePageRender, type RenderedPage } from '../../src/ui/read/useScanRender';
import type { PageBitmap } from '../../src/worker/protocol';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function fakeBitmap(width: number, height: number): PageBitmap {
  return { width, height, bitmap: { width, height, close: () => undefined } as unknown as ImageBitmap, rgba: null };
}

function closedBitmap(): PageBitmap {
  return { width: 100, height: 100, bitmap: { width: 0, height: 0, close: () => undefined } as unknown as ImageBitmap, rgba: null };
}

describe('page render fallback during rapid page turns', () => {
  it('keeps the previous page bitmap drawn in the slot until an uncached page renders and prefers any cached scale of the target page', () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const page1 = fakeBitmap(600, 800);
    const page3Small = fakeBitmap(300, 400);
    const cached = new Map<string, PageBitmap>([
      ['1|1', page1],
      ['3|0.5', page3Small],
    ]);
    const session: BookSession = sessionStandIn({
      document: {
        info: { outline: [], pageCount: 10 },
        pageSize: () => ({ width: 600, height: 800 }),
        cachedPageImage: (page: number, _rect: unknown, scale: number) => cached.get(`${page}|${scale}`) ?? null,
        pageImage: () => new Promise<PageBitmap>(() => undefined),
      },
    }).session;
    const panel = panelOf(session);
    const slotFallback: { current: RenderedPage | null } = { current: null };
    const seen: (RenderedPage | null)[] = [];

    function Harness({ page, scale, base }: { page: number; scale: number; base: number }): React.JSX.Element {
      const rendered = usePageRender(page, scale, base, 0, slotFallback);
      seen.push(rendered);
      return React.createElement(BitmapCanvas, { bitmap: rendered?.bitmap ?? null, className: 'asi-book-page__canvas' });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const show = (page: number, scale: number, base: number): void => {
      act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(Harness, { key: page, page, scale, base }) })));
    };

    show(1, 1, 1);
    expect(seen.at(-1)).toEqual({ bitmap: page1, page: 1 });
    expect(slotFallback.current).toEqual({ bitmap: page1, page: 1 });
    expect(host.querySelector('canvas')?.dataset.drawn).toBe('true');

    // Uncached page 2 keeps page 1 drawn in the slot with page 1's page index.
    show(2, 1, 1);
    expect(seen.at(-1)).toEqual({ bitmap: page1, page: 1 });
    expect(host.querySelector('canvas')?.dataset.drawn).toBe('true');

    // Page 3 seen at 0.5x reuses its own smaller bitmap when shown at 2x instead of falling back to page 1.
    show(3, 0.5, 0.5);
    expect(seen.at(-1)).toEqual({ bitmap: page3Small, page: 3 });
    show(1, 1, 1);
    expect(slotFallback.current).toEqual({ bitmap: page1, page: 1 });
    show(3, 2, 1);
    expect(seen.at(-1)).toEqual({ bitmap: page3Small, page: 3 });
    expect(drawImage).toHaveBeenCalledWith(page3Small.bitmap, 0, 0);

    // A closed ImageBitmap in slotFallback is ignored rather than passed to drawImage.
    slotFallback.current = { bitmap: closedBitmap(), page: 1 };
    show(4, 1, 1);
    expect(seen.at(-1)).toBeNull();
    expect(host.querySelector('canvas')?.dataset.drawn).toBeUndefined();
  });

  it('keeps the fallback page own size and cached art rects in dark mode without recomputing its toned cache', async () => {
    const putImageData = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData } as unknown as CanvasRenderingContext2D);
    vi.stubGlobal('ImageData', class {
      constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
    });
    const page0Bitmap: PageBitmap = { width: 8, height: 8, bitmap: null, rgba: new Uint8ClampedArray(8 * 8 * 4).fill(240) };
    const reader = { page: () => new Promise<never>(() => undefined), store: createStore(() => ({ highlights: [], tone: 'dark' as const })) };
    const session = sessionStandIn({
      reader,
      document: {
        info: { outline: [], pageCount: 3 },
        pageSize: (page: number) => (page === 0 ? { width: 600, height: 800 } : { width: 400, height: 500 }),
        cachedPageImage: (page: number) => (page === 0 ? page0Bitmap : null),
        pageImage: () => new Promise<PageBitmap>(() => undefined),
        imageDraws: (page: number) => Promise.resolve(
          page === 0
            ? [{ kind: 'image' as const, bbox: [100, 100, 400, 500] as const, visible: [100, 100, 400, 500] as const }]
            : [{ kind: 'image' as const, bbox: [20, 20, 120, 120] as const, visible: [20, 20, 120, 120] as const }],
        ),
      },
    }, { extracted: false }).session;
    const panel = panelOf(session);
    const readerContext = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
    const slotFallback: { current: RenderedPage | null } = { current: null };
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const show = async (page: number): Promise<void> => {
      await act(async () => {
        root?.render(React.createElement(
          PanelProvider,
          {
            value: panel,
            children: React.createElement(
              ReaderProvider,
              {
                value: readerContext,
                children: React.createElement(ReaderPage, { page, width: 300, height: 400, scale: 1, base: 1, slotFallback, onEmptyPress: () => undefined }),
              },
            ),
          },
        ));
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    try {
      await show(0);
      const firstDraws = putImageData.mock.calls.length;
      expect(firstDraws).toBeGreaterThan(0);

      // Turning to uncached page 1 with different pageSize & artRects keeps page 0's toned cache intact (zero repaint).
      await show(1);
      expect(putImageData.mock.calls.length).toBe(firstDraws);

      // Returning to page 0 still hits the exact cached dark-mode result without re-toning.
      await show(0);
      expect(putImageData.mock.calls.length).toBe(firstDraws);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
