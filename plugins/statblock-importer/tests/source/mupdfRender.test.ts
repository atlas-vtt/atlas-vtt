import type { Pixmap } from 'mupdf';
import { describe, expect, it } from 'vitest';
import { toRgba } from '../../src/source/mupdfRender';

function fakePixmap(opts: { width: number; height: number; stride: number; components: number; alpha: number; pixels: number[] }): Pixmap {
  const bytes = new Uint8ClampedArray(opts.pixels);
  return {
    getWidth: () => opts.width,
    getHeight: () => opts.height,
    getStride: () => opts.stride,
    getNumberOfComponents: () => opts.components,
    getAlpha: () => opts.alpha,
    getPixels: () => bytes,
  } as unknown as Pixmap;
}

describe('toRgba', () => {
  it('converts opaque 3-channel RGB pixmaps with tight stride accurately', () => {
    const pixmap = fakePixmap({
      width: 2,
      height: 2,
      stride: 6,
      components: 3,
      alpha: 0,
      pixels: [
        10, 20, 30, 40, 50, 60,
        200, 150, 100, 0, 255, 128,
      ],
    });
    const result = toRgba(pixmap);
    expect([result.width, result.height]).toEqual([2, 2]);
    expect([...result.rgba]).toEqual([
      10, 20, 30, 255, 40, 50, 60, 255,
      200, 150, 100, 255, 0, 255, 128, 255,
    ]);
  });

  it('respects row padding when stride exceeds width * 3 on opaque RGB pixmaps', () => {
    const pixmap = fakePixmap({
      width: 2,
      height: 2,
      stride: 8,
      components: 3,
      alpha: 0,
      pixels: [
        1, 2, 3, 4, 5, 6, 99, 99,
        7, 8, 9, 10, 11, 12, 88, 88,
      ],
    });
    expect([...toRgba(pixmap).rgba]).toEqual([
      1, 2, 3, 255, 4, 5, 6, 255,
      7, 8, 9, 255, 10, 11, 12, 255,
    ]);
  });

  it('un-premultiplies 4-channel RGBA pixmaps and spreads gray pixmaps', () => {
    const rgbaPixmap = fakePixmap({
      width: 3,
      height: 1,
      stride: 12,
      components: 4,
      alpha: 1,
      pixels: [
        0, 0, 0, 0,
        50, 100, 127, 128,
        10, 20, 30, 255,
      ],
    });
    const rgba = [...toRgba(rgbaPixmap).rgba];
    expect(rgba.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect(rgba.slice(4, 8)).toEqual([Math.round((50 * 255) / 128), Math.round((100 * 255) / 128), Math.round((127 * 255) / 128), 128]);
    expect(rgba.slice(8, 12)).toEqual([10, 20, 30, 255]);

    const grayPixmap = fakePixmap({
      width: 2,
      height: 1,
      stride: 2,
      components: 1,
      alpha: 0,
      pixels: [64, 240],
    });
    expect([...toRgba(grayPixmap).rgba]).toEqual([64, 64, 64, 255, 240, 240, 240, 255]);
  });
});
