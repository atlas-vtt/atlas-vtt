import { degrees, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { at, content, cut, frame, paint, sheet } from './drawing';

describe('the drawing under the square', () => {
  it('reveals the image under a caption and its panel, keeping extensions beyond the square', async () => {
    const result = await cut((page) => {
      paint(page, [15, 20, 185, 180], (x, y) => [204, 6, 12, x > 10 && y > 10 ? 255 : 0]);
      content(page, '0 g 50 80 100 30 re f\n');
      page.drawText('caption', { x: 54, y: 87, size: 15, color: rgb(1, 1, 1) });
    });
    expect(result.source).toBe('stored');
    expect(at(result.art, 170, 95)).toEqual([204, 6, 12, 255]);
    expect(at(result.art, 18, 30)[3]).toBe(0);
    expect(at(result.bare, 70, 100)).toEqual([204, 6, 12, 255]);
    expect(result.bare.rgba.every((c, i) => i % 4 !== 3 || c === 255)).toBe(true);
  });

  it('leaves the scene, an earlier splatter, a border and a neighbour out, and keeps a separate shadow', async () => {
    const result = await cut((page) => {
      paint(page, sheet, () => [44, 80, 120, 255]);
      paint(page, [20, 20, 180, 180], (x, y) => [0, 255, 0, (x + y) % 4 ? 255 : 0]);
      paint(page, [50, 105, 150, 150], (x) => [0, 0, 0, x < 90 ? 110 : 0]);
      paint(page, frame, (x, y) => [200, 0, 0, x >= 20 && x < 100 && y < 80 ? 255 : 0]);
      paint(page, [150, 80, 200, 155], (x) => [255, 255, 0, x > 0 ? 255 : 0]);
      paint(page, [0, 108, 200, 116], () => [255, 0, 255, 255]);
    });
    expect(at(result.art, 100, 110)).toEqual([200, 0, 0, 255]);
    expect(at(result.art, 100, 135)[3]).toBeCloseTo(110, -1);
    for (const x of [18, 48, 155]) expect(at(result.art, x, 95)[3]).toBe(0);
  });

  it('joins strips and retains two distinct figures substantially inside a group frame', async () => {
    const result = await cut((page) => {
      for (let y = 40; y < 160; y += 10) paint(page, [42, y, 92, y + 10], (x) => [255, 0, 0, x > 5 ? 255 : 0]);
      paint(page, [110, 50, 154, 150], (x) => [0, 0, 255, x > 5 ? 255 : 0]);
    });
    expect(at(result.art, 50, 44)).toEqual([255, 0, 0, 255]);
    expect(at(result.art, 50, 154)).toEqual([255, 0, 0, 255]);
    expect(at(result.art, 120, 100)).toEqual([0, 0, 255, 255]);
    expect(at(result.art, 100, 100)[3]).toBe(0);
  });

  it('unmattes a white-matted soft mask before returning straight alpha', async () => {
    const result = await cut((page) => {
      paint(page, frame, (x) => x < 60 ? [255, 127, 127, 128] : [255, 0, 0, 255], [1, 1, 1]);
    });
    expect(at(result.art, 60, 100)).toEqual([255, 0, 0, 128]);
    expect(result.known.data[100 * 200 + 60]).toBe(128);
    expect(result.known.data[100 * 200 + 150]).toBe(255);
    expect(result.known.data[0]).toBe(0);
  });

  it('follows page rotation, crop and the active clip', async () => {
    const result = await cut((page) => {
      page.setCropBox(10, 20, 170, 130);
      page.setRotation(degrees(90));
      content(page, 'q 30 30 70 60 re W n\n');
      paint(page, sheet, (x) => [20, 70, 240, x < 50 ? 0 : 255]);
      content(page, 'Q\n');
    }, [10, 20, 80, 90], [0, 0, 130, 170]);
    expect([result.bare.width, result.bare.height]).toEqual([130, 170]);
    expect(at(result.art, 20, 70)).toEqual([20, 70, 240, 255]);
    expect(at(result.art, 20, 30)[3]).toBe(0);
    expect(at(result.art, 80, 70)[3]).toBe(0);
  });
});
