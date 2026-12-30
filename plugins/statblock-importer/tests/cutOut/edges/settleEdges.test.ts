import { describe, expect, it } from 'vitest';
import {
  prepareEdgePicture,
  settleEdges,
  settleEdgesWithFacts,
  settlePreparedEdges,
} from '../../../src/cutOut/edges';
import { coarsenMask, compositeOver, edgeHaloError, mulberry32, openKnown } from './drawing';

describe('settleEdges core matting and colour decontamination', () => {
  it('removes white paper halo and snaps soft fur-like edges cleanly over dark vellum', () => {
    const w = 160;
    const h = 160;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 80, y - 80);
        // Wide soft 12px feathered transition simulating fur/hair.
        const a = Math.max(0, Math.min(1, (48 - d) / 12));
        const p = (y * w + x) * 4;
        truthRgba[p] = 110;
        truthRgba[p + 1] = 62;
        truthRgba[p + 2] = 34;
        truthRgba[p + 3] = Math.round(a * 255);
      }
    }

    const scene = compositeOver(w, h, truthRgba, () => [255, 255, 255]);
    const likely = coarsenMask(truthRgba, w, h, 3, -2, 5);
    const known = openKnown(w, h);

    const rawRgba = scene.bare.rgba.slice();
    for (let i = 0; i < w * h; i++) rawRgba[i * 4 + 3] = likely.data[i]!;
    const rawHalo = edgeHaloError({ width: w, height: h, rgba: rawRgba }, scene.truth, [44, 30, 20]);

    const { image, facts } = settleEdgesWithFacts(scene.bare, likely, known);
    const settledHalo = edgeHaloError(image, scene.truth, [44, 30, 20]);

    expect(facts.groundKind).toBe('plain');
    expect(facts.empty).toBe(false);
    expect(facts.nearlyEmpty).toBe(false);
    expect(facts.edgeConfidence).toBeGreaterThan(0.6);
    expect(settledHalo).toBeLessThan(rawHalo * 0.25);
    expect(settledHalo).toBeLessThan(10);
  });

  it('decontaminates edges on textured parchment ground without turning grain into alpha', () => {
    const w = 160;
    const h = 160;
    const rand = mulberry32(42);
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 80, y - 80);
        const a = Math.max(0, Math.min(1, (44 - d) / 6));
        const p = (y * w + x) * 4;
        truthRgba[p] = 55;
        truthRgba[p + 1] = 85;
        truthRgba[p + 2] = 135;
        truthRgba[p + 3] = Math.round(a * 255);
      }
    }

    const scene = compositeOver(w, h, truthRgba, (x, y) => {
      const grad = (x + y) * 0.04;
      const blotch = Math.sin(x * 0.14) * Math.cos(y * 0.12) * 10;
      const grain = (rand() - 0.5) * 20;
      return [
        Math.min(255, Math.max(0, Math.round(234 - grad + blotch + grain))),
        Math.min(255, Math.max(0, Math.round(220 - grad + blotch + grain))),
        Math.min(255, Math.max(0, Math.round(192 - grad + blotch + grain))),
      ];
    });
    const likely = coarsenMask(truthRgba, w, h, -2, 3, 4);
    const { image, facts } = settleEdgesWithFacts(scene.bare, likely, openKnown(w, h));

    expect(facts.groundKind).toBe('textured');
    // Exterior parchment corners must remain completely clear.
    expect(image.rgba[3]).toBe(0);
    expect(image.rgba[(w - 1) * 4 + 3]).toBe(0);
    expect(edgeHaloError(image, scene.truth, [30, 20, 14])).toBeLessThan(18);
  });

  it('sharpens edges and reduces halo on a complex painted scene while honouring known', () => {
    const w = 160;
    const h = 160;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 80, y - 80);
        const a = Math.max(0, Math.min(1, (44 - d) / 4));
        const p = (y * w + x) * 4;
        truthRgba[p] = 210;
        truthRgba[p + 1] = 45;
        truthRgba[p + 2] = 40;
        truthRgba[p + 3] = Math.round(a * 255);
      }
    }

    const scene = compositeOver(w, h, truthRgba, (x, y) => [
      Math.round(30 + 90 * (0.5 + 0.5 * Math.sin(x * 0.12))),
      Math.round(90 + 110 * (0.5 + 0.5 * Math.cos(y * 0.11))),
      Math.round(45 + 100 * (0.5 + 0.5 * Math.sin((x + y) * 0.08))),
    ]);
    const likely = coarsenMask(truthRgba, w, h, 3, 2, 5);
    const known = openKnown(w, h);
    // Pin a corner patch to known=0 and center pixel to known=255.
    known.data[5 * w + 5] = 0;
    known.data[80 * w + 80] = 255;

    const rawRgba = scene.bare.rgba.slice();
    for (let i = 0; i < w * h; i++) rawRgba[i * 4 + 3] = likely.data[i]!;
    const rawHalo = edgeHaloError({ width: w, height: h, rgba: rawRgba }, scene.truth, [0, 0, 0]);

    const { image, facts } = settleEdgesWithFacts(scene.bare, likely, known);
    const settledHalo = edgeHaloError(image, scene.truth, [0, 0, 0]);

    expect(facts.groundKind).toBe('complex');
    expect(image.rgba[(5 * w + 5) * 4 + 3]).toBe(0);
    expect(image.rgba[(80 * w + 80) * 4 + 3]).toBe(255);
    expect(settledHalo).toBeLessThan(rawHalo * 0.7);
  });

  it('reuses a prepared picture across brush strokes and matches one-shot settleEdges', () => {
    const w = 128;
    const h = 128;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 32; y < 96; y++) {
      for (let x = 32; x < 96; x++) {
        const p = (y * w + x) * 4;
        truthRgba[p] = 80;
        truthRgba[p + 1] = 120;
        truthRgba[p + 2] = 60;
        truthRgba[p + 3] = 255;
      }
    }
    const scene = compositeOver(w, h, truthRgba, () => [250, 248, 244]);
    const likely1 = coarsenMask(truthRgba, w, h, 0, 0, 3);
    const known = openKnown(w, h);

    const prepared = prepareEdgePicture(scene.bare);
    const first = settlePreparedEdges(prepared, likely1, known);
    const plain = settleEdges(scene.bare, likely1, known, false);
    expect(first.image.rgba).toEqual(plain.rgba);

    // Simulate a user erase brush stroke clearing the right half of the square.
    const likely2Data = likely1.data.slice();
    const known2Data = known.data.slice();
    for (let y = 32; y < 96; y++) {
      for (let x = 64; x < 104; x++) {
        likely2Data[y * w + x] = 0;
        known2Data[y * w + x] = 0;
      }
    }
    const second = settlePreparedEdges(prepared, { width: w, height: h, data: likely2Data }, { width: w, height: h, data: known2Data });
    expect(second.facts.keptShare).toBeLessThan(first.facts.keptShare * 0.65);
    expect(second.image.rgba[(64 * w + 80) * 4 + 3]).toBe(0);
    expect(second.image.rgba[(64 * w + 48) * 4 + 3]).toBe(255);
    const fresh = settleEdges(
      { ...scene.bare, rgba: scene.bare.rgba.slice() },
      { width: w, height: h, data: likely2Data },
      { width: w, height: h, data: known2Data },
      false,
    );
    expect(second.image.rgba).toEqual(fresh.rgba);
  });

  it('reports empty and nearly-empty facts honestly and rejects mismatched dimensions', () => {
    const w = 64;
    const h = 64;
    const bare = { width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4).fill(255) };
    const zeroLikely = { width: w, height: h, data: new Uint8Array(w * h) };
    const known = openKnown(w, h);

    const res = settleEdgesWithFacts(bare, zeroLikely, known);
    expect(res.facts.empty).toBe(true);
    expect(res.facts.nearlyEmpty).toBe(true);
    expect(res.facts.keptShare).toBe(0);
    expect(res.facts.touchesBorder.any).toBe(false);

    expect(() => settleEdgesWithFacts(bare, { width: 32, height: 32, data: new Uint8Array(1024) }, known)).toThrow(RangeError);
  });
});
