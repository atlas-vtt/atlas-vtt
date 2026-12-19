import { describe, expect, it } from 'vitest';
import { readingOrder, type CutOptions } from '../../src/layout/xyCut';
import { column, span, texts } from './layoutFixtures';

const OPTIONS: CutOptions = { minColumnWidth: 0.22 * 612, minGutter: 6 };

describe('reading order', () => {
  it('reads two columns left before right', () => {
    const leaves = readingOrder([...column(318, 80, 5, 'R'), ...column(54, 80, 5, 'L')], OPTIONS);
    expect(texts(leaves).map((leaf) => leaf[0])).toEqual(['L 1', 'R 1']);
  });

  it('reads a full-width heading before the columns under it and a full-width line after them', () => {
    const heading = span(54, 60, 'HEADING ACROSS THE PAGE', 504);
    const footnote = span(54, 400, 'A note across the page', 504);
    const leaves = readingOrder([...column(54, 80, 5, 'L'), footnote, ...column(318, 80, 5, 'R'), heading], OPTIONS);
    expect(texts(leaves).map((leaf) => leaf[0])).toEqual(['HEADING ACROSS THE PAGE', 'L 1', 'R 1', 'A note across the page']);
  });

  it('finds the gutter where a narrow watermark crosses it', () => {
    const watermark = span(230, 700, 'Prepared for a reader', 110, 6);
    const leaves = readingOrder([...column(54, 80, 8, 'L', 120), ...column(318, 80, 8, 'R', 200), watermark], OPTIONS);
    expect(texts(leaves).map((leaf) => leaf[0])).toEqual(['L 1', 'R 1', 'Prepared for a reader']);
  });

  it('keeps a table in rows: cells narrower than a column are no columns', () => {
    const cells = [0, 1, 2].flatMap((row) => [span(54, 100 + row * 12, `STR ${row}`, 30), span(120, 100 + row * 12, `DEX ${row}`, 30), span(186, 100 + row * 12, `CON ${row}`, 30)]);
    expect(readingOrder(cells, OPTIONS)).toHaveLength(1);
  });

  it('reads a box sized to one column as part of that column', () => {
    const box = { bbox: [48, 150, 300, 260] as const, text: undefined };
    const items = [...column(54, 80, 5, 'L', 170), box, ...column(54, 280, 3, 'M', 170), ...column(318, 80, 12, 'R', 200)];
    const order = texts(readingOrder(items, OPTIONS));
    expect(order[0]).toContain('BOX');
    expect(order[0]?.indexOf('M 1')).toBeGreaterThan(order[0]?.indexOf('BOX') ?? Infinity);
    expect(order[1]?.[0]).toBe('R 1');
  });
});
