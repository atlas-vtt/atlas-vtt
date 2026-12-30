import { describe, expect, it } from 'vitest';
import { chooseReading } from '../../../src/cutOut/figure/chooseReading';
import { logitsOfMask, maskOfLogits, pixelsOfView, toView, viewAround, viewOfAll } from '../../../src/cutOut/figure/figureView';
import { runsOut } from '../../../src/cutOut/figure/gridMask';
import { printBlocks } from '../../../src/cutOut/figure/printBlocks';
import type { Rect } from '../../../src/geometry/rect';
import type { Answer } from '../../../src/cutOut/figure/network/maskDecoder';
import { drawnScene } from './drawnScene';

const IMAGE = { width: 1000, height: 800 };
/** Logits of a rectangle of cells, sure of itself unless told otherwise. */
const rectangle = (x0: number, y0: number, x1: number, y1: number, logit = 10): Float32Array => Float32Array.from({ length: 256 * 256 }, (_, i) => {
  const [x, y] = [i % 256, Math.floor(i / 256)];
  return x >= x0 && x < x1 && y >= y0 && y < y1 ? logit : -logit;
});

describe('what the network sees', () => {
  it('is the square and a quarter around it, as far as the image goes', () => {
    expect(viewAround(IMAGE, [400, 300, 600, 500])).toMatchObject({ area: [350, 250, 650, 550], width: 1024, height: 1024 });
    const cornered = viewAround(IMAGE, [0, 0, 200, 200]);
    expect(cornered.area).toEqual([0, 0, 250, 250]);
    expect(cornered.framed).toEqual([0, 0, 819.2, 819.2]);
    expect(viewOfAll(IMAGE, [0, 0, 200, 200])).toMatchObject({ area: [0, 0, 1000, 800], width: 1024, height: 819 });
  });

  it('ends in zeros where the image does', () => {
    const scene = drawnScene();
    const pixels = pixelsOfView(scene, viewOfAll(scene, [0, 0, 100, 100]));
    const pixel = (x: number, y: number): number[] => [...pixels.subarray((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
    expect(pixel(500, 900)).toEqual([0, 0, 0, 0]);
    expect(pixel(500, 800).slice(0, 3).every((value) => value !== 0)).toBe(true);
  });

  it('brings a mask to the image and back', () => {
    const view = viewAround(IMAGE, [400, 300, 600, 500]);
    const drawn = rectangle(64, 64, 192, 192);
    const mask = maskOfLogits(IMAGE, view, drawn);
    const at = (x: number, y: number): boolean => (mask.data[y * 1000 + x] ?? 0) > 127;
    expect([at(430, 330), at(420, 400), at(570, 470), at(580, 400), at(100, 100)]).toEqual([true, false, true, false, false]);
    const again = logitsOfMask(view, mask);
    expect(again.every((logit, i) => (logit > 0) === ((drawn[i] ?? 0) > 0))).toBe(true);
    expect(toView(view, 350, 400)).toEqual([0, 512]);
  });

  it('is too little for a figure that reaches its edge, where the image goes on', () => {
    const view = viewAround(IMAGE, [400, 300, 600, 500]);
    expect([rectangle(0, 50, 100, 100), rectangle(5, 5, 250, 250), rectangle(0, 50, 100, 52)].map((logits) => runsOut(logits, view, view.area, IMAGE))).toEqual([true, false, false]);
    const cornered = viewAround(IMAGE, [0, 0, 200, 200]);
    expect(runsOut(rectangle(0, 0, 100, 100), cornered, cornered.area, IMAGE)).toBe(false);
  });
});

describe('the reading taken for the figure', () => {
  const view = viewOfAll({ width: 1000, height: 1000 }, [200, 200, 800, 800]);
  const answer = (fine: Float32Array, ...logits: Float32Array[]): Answer => ({ sure: fine, fine, readings: logits.map((each) => ({ logits: each, quality: 0.9 })) });

  it('is the one others agree with, not a part or the whole scene', () => {
    const figure = rectangle(90, 80, 160, 190);
    const chosen = chooseReading([answer(rectangle(90, 81, 160, 190), rectangle(100, 90, 120, 110), figure, rectangle(0, 0, 256, 256)), answer(rectangle(91, 80, 160, 190), rectangle(100, 90, 121, 110), rectangle(90, 80, 161, 190), rectangle(20, 20, 240, 240))], view);
    expect([(chosen[130 * 256 + 120] ?? 0) > 0, (chosen[60 * 256 + 60] ?? 0) > 0]).toEqual([true, false]);
  });

  it('may run along the lower edge of the square, where a square around head and shoulders ends', () => {
    const [bust, sky] = [rectangle(100, 90, 160, 256), rectangle(51, 51, 205, 120)];
    expect(chooseReading([answer(sky, bust, sky, bust)], view)).toBe(bust);
  });

  it('is no block of print, though the network is sure of it', () => {
    const [text, figure] = [rectangle(51, 51, 120, 205), rectangle(130, 60, 200, 190, 0.5)];
    const column: Rect[] = Array.from({ length: 12 }, (_, line) => [200, 200 + line * 50, 470, 240 + line * 50]);
    const printed = viewOfAll({ width: 1000, height: 1000 }, [200, 200, 800, 800], printBlocks(column));
    expect(chooseReading([answer(text, text, figure, text)], view)).toBe(text);
    expect(chooseReading([answer(text, text, figure, text)], printed)).toBe(figure);
  });

  it('is not the ground that runs along the edge of the square', () => {
    const ground = rectangle(51, 51, 205, 205);
    const figure = rectangle(70, 70, 190, 190);
    expect(chooseReading([answer(ground, figure, ground, figure)], view)).toBe(figure);
  });
});
