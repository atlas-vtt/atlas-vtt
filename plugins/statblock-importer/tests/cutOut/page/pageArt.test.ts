import { degrees, PDFName, PDFString, rgb } from 'pdf-lib';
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

  it('says where its lines of type stood, shown or hidden, each as high as its letters', async () => {
    const result = await cut((page) => {
      paint(page, sheet, () => [204, 6, 12, 255]);
      page.drawText('a caption', { x: 50, y: 60, size: 10 });
      content(page, '3 Tr\n');
      page.drawText('of a scan', { x: 50, y: 100, size: 10 });
      page.drawText('outside', { x: 260, y: 100, size: 10 });
    });
    const [upper, lower, ...others] = [...result.print].sort((a, b) => a[1] - b[1]);
    expect(others).toEqual([]);
    for (const [line, baseline] of [[upper, 100], [lower, 140]] as const) {
      expect(line![0]).toBeCloseTo(50, 0);
      expect(line![1]).toBeGreaterThan(baseline - 13);
      expect(line![1]).toBeLessThan(baseline - 6);
      expect(line![3]).toBeGreaterThanOrEqual(baseline);
      expect(line![3]).toBeLessThan(baseline + 5);
    }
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

  it('lifts a centred outlined label and its tab without losing the illustration below', async () => {
    const result = await cut((page) => {
      paint(page, frame, (x) => [23, 80, 180, x < 15 ? 0 : 255]);
      content(page, '0 g 70 80 60 40 re f 1 g 77 94 m 81 106 l 85 94 l h 89 94 m 93 106 l 97 94 l h 101 94 m 105 106 l 109 94 l h 113 94 m 117 106 l 121 94 l h f\n');
    });
    expect(at(result.bare, 81, 100)).toEqual([23, 80, 180, 255]);
    expect(at(result.bare, 110, 110)).toEqual([23, 80, 180, 255]);
  });

  it('uses the silhouette of a vector clip around an otherwise opaque image', async () => {
    const result = await cut((page) => {
      content(page, 'q 100 160 m 160 100 l 100 40 l 40 100 l h W n\n');
      paint(page, frame, () => [44, 80, 120, 255]);
      content(page, 'Q\n');
    });
    expect(at(result.art, 50, 50)[3]).toBe(0);
    expect(at(result.art, 100, 100)).toEqual([44, 80, 120, 255]);
  });

  it('respects disabled optional content and ignores invisible OCR', async () => {
    const result = await cut((page) => {
      const context = page.doc.context;
      const hidden = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Notes') }));
      page.doc.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [hidden], D: { OFF: [hidden], Order: [hidden] } }));
      page.node.Resources()!.set(PDFName.of('Properties'), context.obj({ Hidden: hidden }));
      paint(page, frame, (x) => [23, 80, 180, x < 15 ? 0 : 255]);
      content(page, '/OC /Hidden BDC\n');
      paint(page, frame, (x) => [200, 80, 20, x < 10 ? 0 : 255]);
      content(page, 'EMC\nq 3 Tr\n');
      page.drawText('hidden', { x: 50, y: 90, size: 25 });
      content(page, 'Q\n');
    });
    expect(at(result.art, 100, 100)).toEqual([23, 80, 180, 255]);
    expect(at(result.bare, 100, 100)).toEqual([23, 80, 180, 255]);
  });

  it('bounds a very long region while retaining its far end', async () => {
    const result = await cut((page) => {
      page.setSize(50000, 200);
      content(page, '1 0 0 rg 49000 0 1000 200 re f\n');
    }, [49000, 0, 50000, 200], [0, 0, 50000, 200]);
    expect(result.bare.width).toBe(8192);
    expect(at(result.bare, 8150, 10)).toEqual([255, 0, 0, 255]);
  });
});
