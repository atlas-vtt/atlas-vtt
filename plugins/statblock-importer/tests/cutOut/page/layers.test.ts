import { describe, expect, it } from 'vitest';
import { at, content, cut, frame, paint } from './drawing';

describe('the figure in overlapping pictures', () => {
  it.each([255, 110])('chooses the detailed upper layer over a wash with core alpha %i', async (opacity) => {
    const { art, bare } = await cut((page) => {
      // The wash fits the square exactly. The figure's canvas is wider, with transparent margins.
      paint(page, frame, (x, y) => [220, 100 + y, 35, Math.min(opacity, Math.max(0, 20 * (60 - Math.hypot(x - 60, y - 60))))]);
      paint(page, [24, 24, 176, 176], (x, y) => [x % 12 < 6 ? 70 : 190, 30, 60, Math.hypot(x - 76, y - 76) < 38 ? 255 : 0]);
    });
    expect(at(bare, 54, 100)[0]).toBeGreaterThan(200);
    expect(at(art, 54, 100)[3]).toBe(0);
    expect(at(art, 100, 100)).toEqual([70, 30, 60, 255]);
  });

  it('leaves a broad translucent wash behind even when the frame already favours the figure', async () => {
    const { art } = await cut((page) => {
      paint(page, [24, 24, 176, 176], (x, y) => [190, 100, 60, Math.hypot(x - 76, y - 76) < 60 ? 110 : 0]);
      paint(page, frame, (x, y) => [30, y % 10 < 5 ? 20 : 100, 65, Math.hypot(x - 60, y - 60) < 40 ? 255 : 0]);
    });
    expect(at(art, 100, 100)).toEqual([30, 20, 65, 255]);
    expect(at(art, 50, 100)[3]).toBe(0);
  });

  it('reveals the bottom of a Multiply illustration behind a tab at the foot of the square', async () => {
    const { source, bare, known } = await cut((page) => {
      const context = page.doc.context;
      const name = page.node.newExtGState('Blend', context.register(context.obj({ Type: 'ExtGState', BM: 'Multiply' })));
      content(page, `q ${name} gs\n`);
      paint(page, frame, (x, y) => Math.hypot(x - 60, y - 60) < 52 ? [30, 80, 120, 255] : [255, 255, 255, 255]);
      content(page, 'Q\n');
      paint(page, [54, 124, 146, 160], (x) => [130, 20, 40, x < 5 ? 0 : 255]);
    });
    expect(source).toBe('ground');
    expect(at(bare, 100, 140)).toEqual([30, 80, 120, 255]);
    expect(known.data[100 * 200 + 100]).toBe(255);
  });
});
