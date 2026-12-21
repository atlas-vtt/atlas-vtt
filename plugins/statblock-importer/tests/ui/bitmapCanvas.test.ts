// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BitmapCanvas } from '../../src/ui/common/BitmapCanvas';
import { drawTonedBitmap } from '../../src/ui/common/drawTonedBitmap';
import type { PageBitmap } from '../../src/worker/protocol';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A render's bitmap; a closed one has no pixels left, and reads as 0 wide, as the browser's does. */
function render(width: number, closed = false): PageBitmap {
  const image = { width: closed ? 0 : width, height: closed ? 0 : width, close: () => undefined } as unknown as ImageBitmap;
  return { width, height: width, bitmap: image, rgba: null };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a canvas showing a render', () => {
  it('keeps what it shows when handed a bitmap the cache has closed meanwhile', () => {
    const drawn: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function getContext(this: HTMLCanvasElement) {
      return {
        drawImage: (image: ImageBitmap) => {
          if (image.width === 0) throw new DOMException('The image is closed.', 'InvalidStateError');
          drawn.push(image.width);
        },
      } as unknown as CanvasRenderingContext2D;
    });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(React.createElement(BitmapCanvas, { bitmap: render(10) })));
    act(() => root.render(React.createElement(BitmapCanvas, { bitmap: render(20, true) })));
    const canvas = host.querySelector('canvas');
    expect([canvas?.width, canvas?.dataset.drawn, drawn]).toEqual([10, 'true', [10]]);
    act(() => root.render(React.createElement(BitmapCanvas, { bitmap: render(30) })));
    expect([canvas?.width, drawn]).toEqual([30, [10, 30]]);
    act(() => root.unmount());
  });

  it('releases the scratch reader OffscreenCanvas buffer immediately after reading ImageBitmap pixels', () => {
    const readers: { width: number; height: number }[] = [];
    vi.stubGlobal('ImageData', class {
      constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
    });
    vi.stubGlobal('OffscreenCanvas', class {
      constructor(public width: number, public height: number) {
        readers.push(this);
      }
      getContext(_id: string, opts?: { willReadFrequently?: boolean }): unknown {
        if (opts?.willReadFrequently) {
          return {
            drawImage: () => undefined,
            getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(240) }),
          };
        }
        return { putImageData: () => undefined };
      }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => undefined,
      putImageData: () => undefined,
    } as unknown as CanvasRenderingContext2D);
    try {
      const canvas = document.createElement('canvas');
      expect(drawTonedBitmap(canvas, render(16), 'dark', { width: 600, height: 800 }, [])).toBe(true);
      expect(readers[0]).toMatchObject({ width: 0, height: 0 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
