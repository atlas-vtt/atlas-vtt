// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookSession } from '../../src/book/BookSession';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { BitmapCanvas } from '../../src/ui/common/BitmapCanvas';
import { usePageRender } from '../../src/ui/read/useScanRender';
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
    const slotFallback: { current: PageBitmap | null } = { current: null };
    const seen: (PageBitmap | null)[] = [];

    function Harness({ page, scale, base }: { page: number; scale: number; base: number }): React.JSX.Element {
      const bitmap = usePageRender(page, scale, base, 0, slotFallback);
      seen.push(bitmap);
      return React.createElement(BitmapCanvas, { bitmap, className: 'asi-book-page__canvas' });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const show = (page: number, scale: number, base: number): void => {
      act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(Harness, { key: page, page, scale, base }) })));
    };

    show(1, 1, 1);
    expect(seen.at(-1)).toBe(page1);
    expect(slotFallback.current).toBe(page1);
    expect(host.querySelector('canvas')?.dataset.drawn).toBe('true');

    // Uncached page 2 keeps page 1 drawn in the slot without flashing empty.
    show(2, 1, 1);
    expect(seen.at(-1)).toBe(page1);
    expect(host.querySelector('canvas')?.dataset.drawn).toBe('true');

    // Page 3 seen at 0.5x reuses its own smaller bitmap when shown at 2x instead of falling back to page 1.
    show(3, 0.5, 0.5);
    expect(seen.at(-1)).toBe(page3Small);
    show(1, 1, 1);
    expect(slotFallback.current).toBe(page1);
    show(3, 2, 1);
    expect(seen.at(-1)).toBe(page3Small);
    expect(drawImage).toHaveBeenCalledWith(page3Small.bitmap, 0, 0);

    // A closed ImageBitmap in slotFallback is ignored rather than passed to drawImage.
    slotFallback.current = closedBitmap();
    show(4, 1, 1);
    expect(seen.at(-1)).toBeNull();
    expect(host.querySelector('canvas')?.dataset.drawn).toBeUndefined();
  });
});
