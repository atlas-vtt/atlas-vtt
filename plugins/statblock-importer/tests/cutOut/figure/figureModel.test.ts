import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { halfToFloat, openFigureModel } from '../../../src/cutOut/figure/network/figureModel';
import { figureModelBundle, readFigureModel } from '../../../vite/figureModel.mts';

const HEADER = new TextEncoder().encode(JSON.stringify([{ name: 'layer', rows: 2, columns: 3 }, { name: 'shift', rows: 2 }]));

/** Two rows of three steps with their scales and biases, and a vector; halves of 1, 0.5, -2, 0, 0.25 and -1. */
function smallModel(): Uint8Array {
  const halves = Uint16Array.of(0x3c00, 0x3800, 0xc000, 0x0000, 0x3400, 0xbc00);
  const length = new Uint8Array(Uint32Array.of(HEADER.length).buffer);
  return Uint8Array.from([...length, ...HEADER, ...new Uint8Array(Int8Array.of(1, -2, 3, 127, 0, -127).buffer), ...new Uint8Array(halves.buffer)]);
}

describe('the file of weights', () => {
  it('gives matrices with a scale and a bias for each row, and vectors', () => {
    const model = openFigureModel(smallModel());
    const { rows, columns, steps, scale, bias } = model.matrix('layer');
    expect([rows, columns, [...steps], [...scale], [...bias]]).toEqual([2, 3, [1, -2, 3, 127, 0, -127], [1, 0.5], [-2, 0]]);
    expect([...model.vector('shift')]).toEqual([0.25, -1]);
  });

  it('refuses a file cut short, and a layer it does not have', () => {
    expect(() => openFigureModel(smallModel().slice(0, -2))).toThrow('length');
    expect(() => openFigureModel(smallModel()).matrix('other')).toThrow('other');
  });

  it('reads the smallest and the odd half floats', () => {
    expect([0x0001, 0x03ff, 0x0400, 0x7bff].map(halfToFloat)).toEqual([2 ** -24, 1023 * 2 ** -24, 2 ** -14, 65504]);
    expect([halfToFloat(0x7c00), halfToFloat(0x7e00)]).toEqual([Infinity, NaN]);
  });

  it('is in the bundle as it lies in the plugin folder', () => {
    const { load } = figureModelBundle() as unknown as { load(id: string): string | null };
    const base64 = /"(.*)"/.exec(load('\0virtual:asi-figure-model') ?? '')?.[1] ?? '';
    expect(new Uint8Array(gunzipSync(Buffer.from(base64, 'base64')))).toEqual(readFigureModel());
    expect(load('another')).toBeNull();
  });
});
