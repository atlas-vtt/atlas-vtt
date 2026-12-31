import { describe, expect, it } from 'vitest';
import { maskOfImage } from '../../src/source/mupdfBorrowed';
import { loadMupdf } from '../../src/source/mupdfLoader';

/** A picture with a mask of 4 MB. */
const SIDE = 2048;

describe('an image\'s mask looked at', () => {
  it('goes with its image, however many are looked at', async () => {
    const { mupdf } = await loadMupdf();
    const pixmap = (space: InstanceType<typeof mupdf.ColorSpace>, side: number): InstanceType<typeof mupdf.Pixmap> => {
      const made = new mupdf.Pixmap(space, [0, 0, side, side], false);
      made.clear(128);
      return made;
    };
    const heapBytes = (): number => {
      const probe = pixmap(mupdf.ColorSpace.DeviceGray, 1);
      try {
        return probe.getPixels().buffer.byteLength;
      } finally {
        probe.destroy();
      }
    };
    const look = (): void => {
      const pixels = [pixmap(mupdf.ColorSpace.DeviceRGB, 1), pixmap(mupdf.ColorSpace.DeviceGray, SIDE)] as const;
      const own = new mupdf.Image(pixels[1]);
      const image = new mupdf.Image(pixels[0], own);
      own.destroy();
      const mask = maskOfImage(image);
      expect([mask?.getWidth(), mask?.getHeight()]).toEqual([SIDE, SIDE]);
      for (const each of [mask, image, ...pixels]) each?.destroy();
    };
    look();
    const before = heapBytes();
    for (let count = 0; count < 40; count++) look();
    expect(heapBytes() - before).toBeLessThan(40 * 1024 * 1024);
  });
});
