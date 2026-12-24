import { describe, expect, it } from 'vitest';
import { splitBlocks } from '../../src/layout/blocks';
import { buildLines, joinSpanTexts } from '../../src/layout/lines';
import { columnStarts, layoutPage } from '../../src/layout/pageLayout';
import { column, span } from './layoutFixtures';

describe('lines', () => {
  it('groups spans on one baseline left to right, and adds a space only where the ink is apart', () => {
    const label = span(54, 100, 'Difficulty:', 40);
    const value = span(94, 100.5, ' 12', 12);
    const next = span(54, 112, 'Thresholds:', 40);
    const tight = span(94, 112, '8/14', 16);
    const lines = buildLines([value, next, label, tight]);
    expect(lines.map((line) => line.text)).toEqual(['Difficulty: 12', 'Thresholds:8/14']);
    expect(joinSpanTexts([span(54, 100, 'HP', 10), span(70, 100, '3', 5)])).toBe('HP 3');
  });
});

describe('blocks', () => {
  it('starts a block at a paragraph gap and at a heading', () => {
    const lines = [...column(54, 100, 3, 'A'), span(54, 160, 'HEADING', 60, 14), ...column(54, 178, 2, 'B')];
    expect(splitBlocks(buildLines(lines))).toEqual([[0, 1, 2], [3], [4, 5]]);
  });
});

describe('page layout', () => {
  it('puts a box in the flow where it stands and numbers columns from the left', () => {
    const boxed = column(60, 260, 4, 'Box', 200);
    const layout = layoutPage([...column(54, 80, 10, 'L', 200), ...boxed, ...column(318, 80, 20, 'R', 200)], [[48, 245, 296, 310]], 612, 792);
    expect(layout.containers).toHaveLength(1);
    expect(layout.regions.map((region) => [region.container, region.column])).toEqual([[null, 0], [0, 0], [null, 1]]);
    expect(layout.lines[layout.blocks[layout.regions[1]?.blocks[0] ?? 0]?.lines[0] ?? 0]?.text).toBe('Box 1');
  });

  it('clusters left edges into columns', () => {
    expect(columnStarts([54, 318, 60, 320, 54], 612)).toEqual([54, 318]);
  });
});
