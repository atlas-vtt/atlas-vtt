import { describe, expect, it } from 'vitest';
import { at, content, cut, frame, paint, sheet } from './drawing';

describe('paper and ink', () => {
  it('keeps white inside the outline unknown on a gently textured ground', async () => {
    const { source, known, art } = await cut((page) => {
      paint(page, frame, (x, y) => {
        const d = Math.max(Math.abs(x - 60), Math.abs(y - 60));
        const texture = (x + 2 * y) % 5;
        if (d >= 27 && d < 31) return [10, 10, 10, 255];
        return [255 - texture, 255 - texture, 255 - texture, 255];
      });
    });
    expect(source).toBe('ground');
    expect(art).toBeNull();
    expect(known.data[0]).toBe(0);
    expect(known.data[100 * 200 + 50]).toBe(0);
    expect(known.data[100 * 200 + 70]).toBe(128);
    expect(known.data[100 * 200 + 100]).toBe(128);
  });

  it('reads the unblended plate over patterned paper for Multiply', async () => {
    const { source, known, bare } = await cut((page) => {
      paint(page, sheet, (x) => x % 2 ? [30, 80, 90, 255] : [220, 180, 90, 255]);
      const context = page.doc.context;
      const name = page.node.newExtGState('Blend', context.register(context.obj({ Type: 'ExtGState', BM: 'Multiply' })));
      content(page, `q ${name} gs\n`);
      paint(page, frame, (x, y) => Math.hypot(x - 60, y - 60) < 30 ? [40, 20, 10, 255] : [255, 255, 255, 255]);
      content(page, 'Q\n');
    });
    expect(source).toBe('ground');
    expect(at(bare, 49, 100)).toEqual([30, 80, 90, 255]);
    expect(known.data[100 * 200 + 49]).toBe(0);
    expect(known.data[100 * 200 + 100]).toBe(255);
  });

  it('compares with the paper picture beneath an opaque placement', async () => {
    const { source, known } = await cut((page) => {
      const paper = (x: number, y: number): [number, number, number, number] => [x, y, 128, 255];
      paint(page, sheet, paper);
      paint(page, frame, (x, y) => Math.abs(x - 60) + Math.abs(y - 60) < 40 ? [211, 20, 10, 255] : paper(x + 40, y + 40));
    });
    expect(source).toBe('ground');
    expect(known.data[100 * 200 + 55]).toBe(0);
    expect(known.data[100 * 200 + 100]).toBe(128);
  });

  it('does not turn a painting with a hairline white margin into a silhouette', async () => {
    const { source, known } = await cut((page) => {
      paint(page, frame, (x, y) => x < 2 || y < 2 || x > 117 || y > 117 ? [255, 255, 255, 255] : [x, y, 100, 255]);
    });
    expect(source).toBe('painted');
    expect(known.data[100 * 200 + 20]).toBe(0);
    expect(known.data[100 * 200 + 100]).toBe(128);
  });

  it('closes a one-pixel break in ink over parchment without flooding the open gap beside an arm', async () => {
    const { art } = await cut((page) => {
      content(page, '0.8 0.6 0.4 rg 0 0 200 200 re f\n');
      paint(page, frame, (x, y) => {
        const d = Math.max(Math.abs(x - 60), Math.abs(y - 60));
        const body = d >= 28 && d <= 30 && !(x === 60 && y < 40);
        const arm = (y === 36 && x >= 90 && x <= 110) || (x === 110 && y >= 36 && y < 95);
        return [0, 0, 0, body || arm ? 255 : 0];
      });
    });
    expect(at(art, 100, 100)).toEqual([204, 153, 102, 255]);
    expect(at(art, 140, 100)[3]).toBe(0);
    expect(at(art, 150, 100)).toEqual([0, 0, 0, 255]);
    expect(at(art, 50, 100)[3]).toBe(0);
  });

  it('fills one-bit stencil outlines and leaves the exterior transparent', async () => {
    const { art } = await cut((page) => {
      const context = page.doc.context;
      const bits = new Uint8Array(32 * 4).fill(255);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          if (Math.max(Math.abs(x - 16), Math.abs(y - 16)) === 10) bits[y * 4 + (x >> 3)]! &= ~(128 >> (x % 8));
        }
      }
      const stencil = context.register(context.stream(bits, { Type: 'XObject', Subtype: 'Image', ImageMask: true, BitsPerComponent: 1, Width: 32, Height: 32 }));
      const name = page.node.newXObject('Stencil', stencil);
      content(page, `q 0 g 128 0 0 128 36 36 cm ${name} Do Q\n`);
    });
    expect(at(art, 100, 100)).toEqual([255, 255, 255, 255]);
    expect(at(art, 50, 100)[3]).toBe(0);
    expect(at(art, 61, 100)[0]).toBeLessThan(3);
  });

  it('recognises a vector drawing and suppresses a row of separate letter outlines', async () => {
    const { art, bare } = await cut((page) => {
      content(page, '0 g 100 160 m 160 100 l 100 40 l 40 100 l h 3 w S\n');
      for (let x = 62; x < 134; x += 12) content(page, `${x} 94 m ${x + 5} 106 l ${x + 10} 94 l h f\n`);
    });
    expect(at(bare, 67, 100)).toEqual([255, 255, 255, 255]);
    expect(at(art, 100, 100)).toEqual([255, 255, 255, 255]);
    expect(at(art, 10, 10)[3]).toBe(0);
  });
});
