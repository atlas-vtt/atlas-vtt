import { describe, expect, it } from 'vitest';
import { settleEdgesWithFacts } from '../../../src/cutOut/edges';
import { compositeOver, openKnown } from './drawing';

describe('settleEdges special cases', () => {
  it('recovers a thin spear dropped by coarse likely when connected to the figure on plain ground', () => {
    const w = 180;
    const h = 180;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const inBody = Math.hypot(x - 90, y - 105) <= 32;
        // Thin 3px spear extending 45px upward-right from the body.
        const inSpear = y >= 25 && y <= 105 && Math.abs(x - (90 + (105 - y) * 0.45)) <= 1.6;
        if (inBody || inSpear) {
          truthRgba[p] = 48;
          truthRgba[p + 1] = 36;
          truthRgba[p + 2] = 30;
          truthRgba[p + 3] = 255;
        }
      }
    }
    const scene = compositeOver(w, h, truthRgba, () => [252, 250, 246]);
    // Coarse likely knows ONLY the round body and completely missed the spear.
    const likelyData = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 90, y - 105);
        likelyData[y * w + x] = d <= 30 ? 245 : d <= 38 ? Math.round(((38 - d) / 8) * 245) : 0;
      }
    }

    const { image } = settleEdgesWithFacts(scene.bare, { width: w, height: h, data: likelyData }, openKnown(w, h));
    // Check multiple points along the recovered spear shaft up to the tip.
    const tipX = Math.round(90 + (105 - 30) * 0.45);
    const midX = Math.round(90 + (105 - 55) * 0.45);
    expect(image.rgba[(55 * w + midX) * 4 + 3]).toBeGreaterThan(200);
    expect(image.rgba[(30 * w + tipX) * 4 + 3]).toBeGreaterThan(200);
  });

  it('keeps enclosed white interiors solid on white paper for both coloured and B&W ink art', () => {
    const w = 160;
    const h = 160;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    // B&W ink outline (ring radius 38..42 with a 1px hair-crack at top) enclosing a pure white interior.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 80, y - 80);
        const p = (y * w + x) * 4;
        if (d <= 42) {
          const isCrack = x === 80 && y < 80 && d >= 38;
          const isInk = d >= 38 && !isCrack;
          truthRgba[p] = isInk ? 10 : 255;
          truthRgba[p + 1] = isInk ? 10 : 255;
          truthRgba[p + 2] = isInk ? 10 : 255;
          truthRgba[p + 3] = 255;
        }
      }
    }
    const scene = compositeOver(w, h, truthRgba, () => [255, 255, 255]);
    // Simulate a B&W woodcut where PageArt cleared exterior (known=0) and coarse likely scored the white interior low!
    const known = openKnown(w, h);
    const likelyData = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 80, y - 80);
        const i = y * w + x;
        if (d > 44) known.data[i] = 0;
        likelyData[i] = d >= 36 && d <= 44 ? 220 : 15;
      }
    }

    const { image } = settleEdgesWithFacts(scene.bare, { width: w, height: h, data: likelyData }, known);
    // Enclosed white interior must stay solid white, never hollowed into a wire ring.
    expect(image.rgba[(80 * w + 80) * 4 + 3]).toBe(255);
    expect(image.rgba[(70 * w + 90) * 4 + 3]).toBe(255);
    // Exterior white paper stays transparent.
    expect(image.rgba[(10 * w + 10) * 4 + 3]).toBe(0);
    // Antialiased ink outline has crisp dark foreground without grey smear.
    expect(image.rgba[(80 * w + 120) * 4]).toBeLessThan(25);
  });

  it('drops distant crumbs and border frame lines while preserving nearby sparks and known foreground', () => {
    const w = 180;
    const h = 180;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    const likelyData = new Uint8Array(w * h);
    const known = openKnown(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        const inMain = Math.hypot(x - 90, y - 95) <= 36;
        const inSpark = Math.hypot(x - 134, y - 95) <= 6; // close to main body
        const inCrumb = Math.hypot(x - 18, y - 160) <= 4; // distant speck
        const inFrame = y >= 1 && y <= 3 && x >= 10 && x <= 170; // thin border frame line
        const inKnownFg = Math.hypot(x - 162, y - 160) <= 5;

        if (inMain || inSpark || inCrumb || inFrame || inKnownFg) {
          truthRgba[p] = inSpark ? 40 : 70;
          truthRgba[p + 1] = inSpark ? 190 : 50;
          truthRgba[p + 2] = inSpark ? 245 : 40;
          truthRgba[p + 3] = 255;
          likelyData[i] = 235;
        }
        if (inKnownFg) known.data[i] = 255;
      }
    }

    const scene = compositeOver(w, h, truthRgba, () => [250, 248, 245]);
    const { image } = settleEdgesWithFacts(scene.bare, { width: w, height: h, data: likelyData }, known);

    // Main body, nearby spark, and known=255 part survive.
    expect(image.rgba[(95 * w + 90) * 4 + 3]).toBe(255);
    expect(image.rgba[(95 * w + 134) * 4 + 3]).toBeGreaterThan(200);
    expect(image.rgba[(160 * w + 162) * 4 + 3]).toBe(255);
    // Distant speck and border frame line are removed.
    expect(image.rgba[(160 * w + 18) * 4 + 3]).toBe(0);
    expect(image.rgba[(2 * w + 90) * 4 + 3]).toBe(0);
  });

  it('keeps cropped borders clean and reports exact border contact in facts', () => {
    const w = 140;
    const h = 140;
    const truthRgba = new Uint8ClampedArray(w * h * 4);
    const likelyData = new Uint8Array(w * h);

    // Figure cropped cleanly along the left (x=0) and bottom (y=h-1) borders.
    for (let y = 45; y < h; y++) {
      for (let x = 0; x < 85; x++) {
        const i = y * w + x;
        const p = i * 4;
        truthRgba[p] = 60;
        truthRgba[p + 1] = 45;
        truthRgba[p + 2] = 95;
        truthRgba[p + 3] = 255;
        likelyData[i] = 250;
      }
    }
    const scene = compositeOver(w, h, truthRgba, () => [255, 255, 255]);
    const { image, facts } = settleEdgesWithFacts(scene.bare, { width: w, height: h, data: likelyData }, openKnown(w, h));

    // Cropped edges must stay solid right up to the border pixel.
    expect(image.rgba[(90 * w + 0) * 4 + 3]).toBe(255);
    expect(image.rgba[((h - 1) * w + 40) * 4 + 3]).toBe(255);
    expect(facts.touchesBorder).toEqual({
      top: false,
      right: false,
      bottom: true,
      left: true,
      any: true,
    });
  });
});
