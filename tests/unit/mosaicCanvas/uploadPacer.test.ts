import { describe, expect, it } from 'vitest';
import { UploadPacer } from '../../../src/app/pixi/mosaicCanvas/uploadPacer';

/** A pacer on a clock that each upload moves on by what `costOf` says for it. */
function pacer(budgetMs: number): { pacer: UploadPacer; frame: (costs: number[]) => number[] } {
  let clock = 0;
  const paced = new UploadPacer(budgetMs, () => clock);
  return {
    pacer: paced,
    frame: (costs) => paced.run(costs.map((cost, index) => ({ cost, index })), ({ cost }) => { clock += cost; }).map(item => item.index),
  };
}

describe('UploadPacer', () => {
  it('runs one upload of a frame whose next would pass the budget', () => {
    const { frame } = pacer(2);
    expect(frame([1.5, 1.5, 1.5, 1.5])).toEqual([0]);
    expect(frame([1.5, 1.5, 1.5])).toEqual([0]);
  });

  it('runs as many cheap uploads as fit the budget', () => {
    const { frame } = pacer(2);
    expect(frame(Array.from({ length: 20 }, () => 0.3))).toHaveLength(6);
  });

  it('runs one upload a frame even when one costs more than the whole budget', () => {
    const { frame, pacer: paced } = pacer(2);
    expect(frame([5, 5, 5])).toEqual([0]);
    expect(frame([5, 5])).toEqual([0]);
    expect(paced.costMs).toBe(5);
  });

  it('follows what uploads cost on the device as it runs: after one slow upload, cheap ones fill the frame again', () => {
    const { frame } = pacer(2);
    expect(frame([8, 0.25, 0.25])).toEqual([0]);
    const counts: number[] = [];
    for (let i = 0; i < 12; i++) counts.push(frame(Array.from({ length: 20 }, () => 0.25)).length);
    expect(counts[0]).toBe(1);
    expect(counts.at(-1)).toBe(7);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
  });

  it('runs nothing of an empty queue', () => {
    expect(pacer(2).frame([])).toEqual([]);
  });
});
