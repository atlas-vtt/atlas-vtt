import { describe, expect, it } from 'vitest';
import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import { gridScoreCells, labelGrids } from '../../src/textReader/align/labelGrid';

const KNOWN = new Set(['str', 'dex', 'con', 'ac', 'hit points']);
const known = (key: string): boolean => KNOWN.has(key);

/** A line at `y` whose runs start where given; each character is 4 points wide. */
function line(index: number, y: number, runs: readonly (readonly [text: string, x: number])[]): BookLine {
  const spans: LineSpan[] = runs.map(([text, x], at) => ({
    id: `p0:s${index * 10 + at}`, raw: [`p0:s${index * 10 + at}`], text, bbox: [x, y, x + text.length * 4, y + 8], look: 'Sans|8|000000', face: 'Sans', size: 8, color: 0, bold: false, italic: false, symbol: false,
  }));
  const x0 = Math.min(...spans.map((span) => span.bbox[0])), x1 = Math.max(...spans.map((span) => span.bbox[2]));
  return {
    index, id: `l${index}`, page: 0, region: 0, column: 0, container: null, block: index, bbox: [x0, y, x1, y + 8], regionBox: [0, 0, 600, 800],
    text: runs.map(([text]) => text).join(' '), spans, look: 'Sans|8|000000', size: 8, bullet: false, onArt: false, endHyphen: null,
  };
}

const values = (lines: readonly BookLine[]): [string, string][][] => labelGrids(lines, known).map((grid) => grid.pairs.map((pair) => [pair.label, pair.value]));

describe('label grids', () => {
  it('gives each value under a label to that label, its bracketed modifier with it', () => {
    const lines = [line(0, 100, [['STR', 50], ['DEX', 100], ['CON', 150]]), line(1, 110, [['15 (+2)', 44], ['11 (+0)', 94], ['16 (+3)', 144]])];
    expect(values(lines)).toEqual([[['str', '15 (+2)'], ['dex', '11 (+0)'], ['con', '16 (+3)']]]);
  });

  it('places values that share one span by their characters, and a modifier split from its score stays with it', () => {
    const lines = [line(0, 100, [['STR', 50], ['DEX', 100], ['CON', 150]]), line(1, 110, [['8 (−1) 9 (−1)', 46], ['6', 148], ['(−2)', 154]])];
    expect(values(lines)).toEqual([[['str', '8 (−1)'], ['dex', '9 (−1)'], ['con', '6 (−2)']]]);
  });

  it('reads labels set in one run and a known label of several words', () => {
    const lines = [line(0, 100, [['STR DEX', 50], ['Hit Points', 100]]), line(1, 110, [['3', 50], ['4', 66], ['12', 112]])];
    expect(values(lines)).toEqual([[['str', '3'], ['dex', '4'], ['hit points', '12']]]);
  });

  it('is no grid where prose follows the labels, a label is unknown or a label has no value under it', () => {
    expect(values([line(0, 100, [['STR', 50], ['DEX', 100]]), line(1, 110, [['The beast has 3 heads', 40]])])).toEqual([]);
    expect(values([line(0, 100, [['STR', 50], ['Weapon', 100]]), line(1, 110, [['3', 50], ['4', 104]])])).toEqual([]);
    expect(values([line(0, 100, [['STR', 50], ['DEX', 100], ['CON', 150]]), line(1, 110, [['3', 50], ['4', 104]])])).toEqual([]);
  });

  it('takes the value line only right under the labels, not one further down the page', () => {
    expect(values([line(0, 100, [['STR', 50], ['DEX', 100]]), line(1, 140, [['3', 50], ['4', 104]])])).toEqual([]);
  });

  it('gives the score labels of a grid as score cells with their numbers in order, and leaves other labels out', () => {
    const lines = [line(0, 100, [['STR', 50], ['AC', 100]]), line(1, 110, [['27 (−2)', 44], ['13', 100]])];
    expect(gridScoreCells(labelGrids(lines, known), new Set(['str'])).map((cell) => [cell.label, cell.numbers])).toEqual([['str', [27, -2]]]);
  });
});
