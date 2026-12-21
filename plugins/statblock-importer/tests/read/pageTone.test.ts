import { describe, expect, it } from 'vitest';
import { applyPageTone, artRegions } from '../../src/read/pageTone';
import type { ImageDraw } from '../../src/source/pdfTypes';

function makeImage(width: number, height: number, fill: readonly [number, number, number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = fill[0];
    rgba[i + 1] = fill[1];
    rgba[i + 2] = fill[2];
    rgba[i + 3] = 255;
  }
  return rgba;
}

function paintRect(
  rgba: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: readonly [number, number, number],
): void {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * width + x) * 4;
      rgba[at] = color[0];
      rgba[at + 1] = color[1];
      rgba[at + 2] = color[2];
      rgba[at + 3] = 255;
    }
  }
}

function rgbAt(rgba: Uint8ClampedArray, width: number, x: number, y: number): [number, number, number] {
  const at = (y * width + x) * 4;
  return [rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0];
}

function contrastRatio([r1, g1, b1]: readonly [number, number, number], [r2, g2, b2]: readonly [number, number, number]): number {
  const rel = (r: number, g: number, b: number): number => {
    const channel = (c: number): number => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const l1 = rel(r1, g1, b1);
  const l2 = rel(r2, g2, b2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('page tone transforms', () => {
  it('returns original pixels unchanged for paper tone', () => {
    const src = makeImage(32, 32, [255, 255, 255]);
    expect(applyPageTone(src, 32, 32, 'paper')).toBe(src);
  });

  it('produces warm parchment with crisp high-contrast ink in sepia tone', () => {
    const src = makeImage(64, 64, [255, 255, 255]);
    paintRect(src, 64, 10, 10, 30, 20, [0, 0, 0]);
    paintRect(src, 64, 10, 30, 30, 50, [30, 90, 200]);
    const out = applyPageTone(src, 64, 64, 'sepia');
    const paper = rgbAt(out, 64, 2, 2);
    const ink = rgbAt(out, 64, 15, 15);
    const blue = rgbAt(out, 64, 15, 40);
    // Warm cream paper (R > G > B), dark ink with > 12:1 contrast, blue remains blue.
    expect(paper[0]).toBeGreaterThan(paper[1]);
    expect(paper[1]).toBeGreaterThan(paper[2]);
    expect(contrastRatio(paper, ink)).toBeGreaterThan(12);
    expect(blue[2]).toBeGreaterThan(blue[0] + 60);
  });

  it('inverts text and preserves heading hues in dark tone with strong contrast', () => {
    const src = makeImage(80, 80, [255, 255, 255]);
    paintRect(src, 80, 8, 8, 40, 16, [0, 0, 0]);
    paintRect(src, 80, 8, 24, 40, 32, [130, 24, 24]);
    paintRect(src, 80, 8, 40, 40, 48, [20, 60, 140]);
    const out = applyPageTone(src, 80, 80, 'dark');
    const bg = rgbAt(out, 80, 2, 2);
    const text = rgbAt(out, 80, 12, 12);
    const crimson = rgbAt(out, 80, 12, 28);
    const navy = rgbAt(out, 80, 12, 44);
    expect(bg[0]).toBeLessThan(40);
    expect(text[0]).toBeGreaterThan(215);
    expect(contrastRatio(bg, text)).toBeGreaterThan(12);
    // Crimson stays red-dominant, navy stays blue-dominant, both exceed WCAG AA 4.5:1.
    expect(crimson[0]).toBeGreaterThan(crimson[1] + 60);
    expect(crimson[0]).toBeGreaterThan(crimson[2] + 60);
    expect(contrastRatio(bg, crimson)).toBeGreaterThan(4.5);
    expect(navy[2]).toBeGreaterThan(navy[0] + 60);
    expect(contrastRatio(bg, navy)).toBeGreaterThan(4.5);
  });

  it('preserves opaque framed coloured artwork and strips bright paper haloes around transparent vignettes', () => {
    const w = 160;
    const h = 160;
    const src = makeImage(w, h, [255, 255, 255]);
    // Opaque framed green landscape at top-left (10..70, 10..70)
    paintRect(src, w, 10, 10, 70, 70, [30, 150, 60]);
    // Transparent vignette at bottom-right (80..150, 80..150): outer 12px is white paper, inner is red art with white eye
    paintRect(src, w, 92, 92, 138, 138, [190, 40, 30]);
    paintRect(src, w, 110, 110, 120, 120, [255, 255, 255]);

    const out = applyPageTone(src, w, h, 'dark', { width: w, height: h }, [[10, 10, 70, 70], [80, 80, 150, 150]]);
    // Page paper is dark charcoal
    expect(rgbAt(out, w, 2, 2)[0]).toBeLessThan(40);
    // Opaque framed art keeps its green hue (not inverted to magenta!)
    const opaque = rgbAt(out, w, 40, 40);
    expect(opaque[1]).toBeGreaterThan(opaque[0] + 80);
    expect(opaque[1]).toBeGreaterThan(opaque[2] + 60);
    // Vignette outer white paper margin is dark charcoal (NO bright white rectangular halo!)
    expect(rgbAt(out, w, 84, 84)[0]).toBeLessThan(40);
    // Vignette coloured interior keeps its red hue (not inverted to cyan!)
    const vigArt = rgbAt(out, w, 100, 100);
    expect(vigArt[0]).toBeGreaterThan(vigArt[1] + 100);
    expect(vigArt[0]).toBeGreaterThan(vigArt[2] + 100);
    // Enclosed white highlight inside the vignette stays bright
    expect(rgbAt(out, w, 115, 115)[0]).toBeGreaterThan(220);
  });

  it('inverts the text of a panel that lies in a painting\'s box with the page, and keeps the paint, flecks too', () => {
    const w = 240;
    const h = 240;
    const src = makeImage(w, h, [250, 246, 238]);
    // A painting in the lower right of its box, with a dark silhouette in it and a fleck of paint apart from it.
    paintRect(src, w, 110, 120, 200, 200, [176, 120, 62]);
    paintRect(src, w, 140, 150, 156, 200, [52, 38, 30]);
    paintRect(src, w, 92, 104, 97, 109, [170, 110, 60]);
    // A text panel on paper over the box's upper left: a line of dark letters, 7 px tall, in words.
    for (let x = 50; x < 104; x += 6) if (x !== 74) paintRect(src, w, x, 60, x + 4, 67, [38, 36, 34]);
    // A thin "O", whose hole is paper the letter encloses and more of it than its stroke.
    paintRect(src, w, 50, 80, 63, 93, [38, 36, 34]);
    paintRect(src, w, 51, 81, 62, 92, [250, 246, 238]);

    const out = applyPageTone(src, w, h, 'dark', { width: w, height: h }, [[40, 40, 200, 200]]);
    const letter = rgbAt(out, w, 51, 63);
    const panel = rgbAt(out, w, 49, 63);
    expect(letter[0]).toBeGreaterThan(180);
    expect(contrastRatio(letter, panel)).toBeGreaterThan(7);
    expect(rgbAt(out, w, 50, 86)[0]).toBeGreaterThan(180);
    expect(rgbAt(out, w, 56, 86)[0]).toBeLessThan(60);
    const paint = rgbAt(out, w, 130, 140);
    expect(paint[0]).toBeGreaterThan(paint[2] + 80);
    expect(rgbAt(out, w, 148, 170)[0]).toBeLessThan(70);
    const fleck = rgbAt(out, w, 94, 106);
    expect(fleck[0]).toBeGreaterThan(fleck[2] + 80);
  });

  it('inverts pure B&W ink drawings cleanly and never inverts already-dark full-bleed cover pages', () => {
    const w = 100;
    const h = 100;
    // White page with B&W line-art box (20..80, 20..80)
    const bw = makeImage(w, h, [255, 255, 255]);
    paintRect(bw, w, 35, 35, 65, 65, [0, 0, 0]);
    const bwDark = applyPageTone(bw, w, h, 'dark', { width: w, height: h }, [[20, 20, 80, 80]]);
    expect(rgbAt(bwDark, w, 25, 25)[0]).toBeLessThan(40);
    expect(rgbAt(bwDark, w, 50, 50)[0]).toBeGreaterThan(210);

    // Full-bleed dark painted cover
    const cover = makeImage(w, h, [35, 45, 75]);
    paintRect(cover, w, 20, 20, 80, 80, [180, 70, 40]);
    const coverDark = applyPageTone(cover, w, h, 'dark');
    expect(rgbAt(coverDark, w, 5, 5)[2]).toBeGreaterThan(rgbAt(coverDark, w, 5, 5)[0]);
    expect(rgbAt(coverDark, w, 5, 5)[0]).toBeLessThan(50);
    expect(rgbAt(coverDark, w, 50, 50)[0]).toBeGreaterThan(150);
  });

  it('filters background sheets, stencils, masks and tiny icons from artRegions', () => {
    const draws: ImageDraw[] = [
      { bbox: [0, 0, 612, 792], visible: [0, 0, 612, 792], kind: 'image' },
      { bbox: [40, 40, 240, 240], visible: [40, 40, 240, 240], kind: 'image' },
      { bbox: [10, 10, 20, 20], visible: [10, 10, 20, 20], kind: 'image' },
      { bbox: [300, 40, 500, 240], visible: [300, 40, 500, 240], kind: 'stencil' },
    ];
    expect(artRegions(draws, { width: 612, height: 792 })).toEqual([[40, 40, 240, 240]]);
  });
});
