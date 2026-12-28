import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { findOpening, MAX_FIRST_SPAN, type AlphaPicture } from '../../../src/app/ringPanel/import/findOpening';

/** The transparency of a ring's silhouette (`tests/fixtures/rings/`: the alpha of the picture, nothing of its art). */
function silhouette(name: string): AlphaPicture {
  const png = PNG.sync.read(readFileSync(new URL(`../../fixtures/rings/${name}.png`, import.meta.url)));
  const alpha = new Uint8Array(png.width * png.height);
  for (let index = 0; index < alpha.length; index++) alpha[index] = png.data[index * 4 + 3]!;
  return { alpha, width: png.width, height: png.height };
}

/** A disc of `alpha` on a picture of `side`: a ring band from `inner` to `outer` half sides around a centre. */
function drawnRing(side: number, inner: number, outer: number, centre = { x: 0, y: 0 }): AlphaPicture {
  const alpha = new Uint8Array(side * side);
  const half = side / 2;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const r = Math.hypot(x + 0.5 - half - centre.x * half, y + 0.5 - half - centre.y * half) / half;
      if (r >= inner && r <= outer) alpha[y * side + x] = 255;
    }
  }
  return { alpha, width: side, height: side };
}

describe('the opening of a ring found from its transparency', () => {
  // Ring Studio's sample rings, as its own files describe them: a frame square on the opening, its half width 1.5 times the opening's radius.
  it.each([
    ['aged-brass', 1512],
    ['brushed-silver', 1551],
    ['forged-steel', 1557],
  ])('lies where Ring Studio measured it in %s', (name, frame) => {
    const found = findOpening(silhouette(name))!;
    const radius = frame / 2 / 1.5 / 627;
    expect(Math.abs(found.opening.x)).toBeLessThan(0.02);
    expect(Math.abs(found.opening.y)).toBeLessThan(0.02);
    expect(Math.abs(found.opening.radius - radius)).toBeLessThan(0.01);
    expect(found.shape).toBeUndefined();
    expect(found.aspect).toBeUndefined();
    expect(found.span).toBeGreaterThan(1);
    expect(found.span).toBeLessThan(1.25);
  });

  it('fits the circle of a frame\'s band past the spikes and skull reaching into its opening', () => {
    const picture = silhouette('uneven-frame');
    const found = findOpening(picture)!;
    const { x, y, radius } = found.opening;
    // The band's inner edge, measured on the picture: 0.50 of its half width around a point a little above its middle
    expect(Math.abs(x)).toBeLessThan(0.01);
    expect(y).toBeGreaterThan(-0.1);
    expect(y).toBeLessThan(-0.06);
    expect(radius).toBeGreaterThan(0.47);
    expect(radius).toBeLessThan(0.52);
    // The ring covers what the spikes take of the circle: no shape is needed, and most of its edge is see-through.
    expect(found.shape).toBeUndefined();
    const half = picture.width / 2;
    let open = 0;
    for (let step = 0; step < 72; step++) {
      const angle = (step / 72) * Math.PI * 2;
      const px = Math.floor(half + (x + Math.cos(angle) * radius * 0.97) * half);
      const py = Math.floor(picture.height / 2 + (y + Math.sin(angle) * radius * 0.97) * half);
      if (picture.alpha[py * picture.width + px]! < 128) open++;
    }
    expect(open / 72).toBeGreaterThan(0.6);
    expect(found.span).toBeGreaterThan(1.2);
    expect(found.span).toBeLessThanOrEqual(MAX_FIRST_SPAN);
  });

  it('gives an opening that is clearly no circle (a thin shield) a shape and the largest circle inside it', () => {
    const side = 200;
    const alpha = new Uint8Array(side * side);
    // A shield: a square top half on a half disc, see-through inside a thin band
    const shield = (u: number, v: number, grow: number): boolean => Math.abs(u) < 0.3 + grow && (v < 0 ? v > -0.35 - grow : Math.hypot(u, v) < 0.3 + grow);
    for (let py = 0; py < side; py++) {
      for (let px = 0; px < side; px++) {
        const [u, v] = [(px + 0.5) / side - 0.5, (py + 0.5) / side - 0.5];
        if (shield(u, v, 0.05) && !shield(u, v, 0)) alpha[py * side + px] = 255;
      }
    }
    const found = findOpening({ alpha, width: side, height: side })!;
    expect(found.shape).toBeDefined();
    expect(found.shape![100 * side + 100]).toBe(255);
    expect(found.shape![(100 - 60) * side + 100 - 50]).toBe(255);
    expect(found.shape![5 * side + 5]).toBe(0);
    expect(found.opening.radius).toBeGreaterThan(0.55);
    expect(found.opening.radius).toBeLessThan(0.62);
  });

  it('says how far an opening that is no circle reaches, so the art covers all of it and not only the circle inside it', () => {
    const side = 200;
    const alpha = new Uint8Array(side * side);
    // A tall shield: a square top on a half disc, see-through inside a thin band, reaching higher than it is wide
    const shield = (u: number, v: number, grow: number): boolean => Math.abs(u) < 0.2 + grow && (v < 0 ? v > -0.4 - grow : Math.hypot(u, v) < 0.2 + grow);
    for (let py = 0; py < side; py++) {
      for (let px = 0; px < side; px++) {
        const [u, v] = [(px + 0.5) / side - 0.5, (py + 0.5) / side - 0.5];
        if (shield(u, v, 0.04) && !shield(u, v, 0)) alpha[py * side + px] = 255;
      }
    }
    const found = findOpening({ alpha, width: side, height: side })!;
    expect(found.shape).toBeDefined();
    const { y, radius, reach } = found.opening;
    // The hole runs from 0.8 half widths above the picture's middle to 0.4 below it; the circle inside it sits in its top
    expect(reach).toBeGreaterThan(radius);
    expect(reach!).toBeCloseTo(Math.max(0.8 + y, 0.4 - y), 1);
  });

  it('puts the band on the square\'s edge and never guesses wider than the cap', () => {
    expect(findOpening(drawnRing(200, 0.7, 1))!.span).toBeCloseTo(1, 1);
    expect(findOpening(drawnRing(200, 0.5, 0.8))!.span).toBeCloseTo(1.25, 1);
    expect(findOpening(drawnRing(200, 0.2, 0.3))!.span).toBe(MAX_FIRST_SPAN);
  });

  it('finds an opening off the picture\'s centre', () => {
    const found = findOpening(drawnRing(300, 0.4, 0.6, { x: 0.1, y: -0.2 }))!;
    expect(found.opening.x).toBeCloseTo(0.1, 2);
    expect(found.opening.y).toBeCloseTo(-0.2, 2);
    expect(found.opening.radius).toBeCloseTo(0.4, 2);
  });

  it('finds none in a picture without transparency or without a hole', () => {
    expect(findOpening({ alpha: new Uint8Array(100 * 100).fill(255), width: 100, height: 100 })).toBeNull();
    expect(findOpening({ alpha: new Uint8Array(100 * 100), width: 100, height: 100 })).toBeNull();
  });
});
