import { describe, expect, it } from 'vitest';
import { findContainers } from '../../src/layout/containers';
import { column } from './layoutFixtures';

describe('containers', () => {
  it('cuts out a box holding text on three baselines, claimed by the outermost box', () => {
    const inside = column(60, 100, 4, 'In', 200);
    const outside = column(318, 100, 4, 'Out', 200);
    const outer = [50, 80, 290, 160] as const;
    const header = [50, 80, 290, 115] as const;
    const { boxes, owner } = findContainers([header, outer], [...inside, ...outside], 612, 792);
    expect(boxes).toEqual([outer]);
    expect(owner).toEqual([0, 0, 0, 0, null, null, null, null]);
  });

  it('ignores page backgrounds, rules and boxes with fewer than three lines', () => {
    const lines = column(60, 100, 2, 'Two', 200);
    const { boxes } = findContainers([[0, 0, 612, 792], [50, 300, 400, 301], [50, 80, 290, 140]], lines, 612, 792);
    expect(boxes).toEqual([]);
  });

  it('takes row stripes of a table for no boxes, but keeps a box under a header bar', () => {
    const rows = column(60, 100, 12, 'Row', 200);
    const stripes = [0, 1, 2, 3, 4].map((row): [number, number, number, number] => [50, 90 + row * 24, 290, 90 + row * 24 + 12 + (row === 2 ? 36 : 0)]);
    expect(findContainers(stripes, rows, 612, 792).boxes).toEqual([]);
    const lines = column(60, 140, 4, 'Box', 200);
    const bar: [number, number, number, number] = [50, 110, 290, 125];
    const box: [number, number, number, number] = [50, 125, 290, 190];
    expect(findContainers([bar, box], lines, 612, 792).boxes).toEqual([box]);
  });

  it('counts a stroked outline and its fill of the same box once', () => {
    const lines = column(60, 100, 3, 'Three', 200);
    const { boxes } = findContainers([[50, 80, 290, 140], [49.5, 79.5, 290.5, 140.5]], lines, 612, 792);
    expect(boxes).toHaveLength(1);
  });
});
