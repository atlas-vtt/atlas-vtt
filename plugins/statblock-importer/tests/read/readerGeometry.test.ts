import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { charRect, destinationTop, invertMatrix, mergeLineRects, pageHeightOf, pageRectOf, sameRect, userRectOf } from '../../src/read/readerGeometry';
import type { Matrix } from '../../src/read/readerTypes';

/** A page whose CropBox starts at (18, 9) and ends at height 709, as MuPDF's matrix from user space says. */
const SHIFTED: Matrix = [1, 0, 0, -1, -18, 709];

describe('the reader\'s geometry', () => {
  it('reads a character\'s box from a line\'s boxes', () => {
    expect(charRect({ boxes: [1, 2, 3, 4, 5, 6, 7, 8] }, 1)).toEqual([5, 6, 7, 8]);
  });

  it('merges the boxes of one line, and keeps lines apart', () => {
    const line1: Rect[] = [[10, 100, 20, 112], [20, 100, 35, 112], [36, 101, 60, 111]];
    const line2: Rect[] = [[10, 114, 40, 126]];
    expect(mergeLineRects([...line1, ...line2])).toEqual([[10, 100, 60, 112], [10, 114, 40, 126]]);
  });

  it('merges characters set top to bottom into one column', () => {
    expect(mergeLineRects([[10, 10, 20, 22], [10, 22, 20, 34]])).toEqual([[10, 10, 20, 34]]);
  });

  it('leaves out boxes without size', () => {
    expect(mergeLineRects([[5, 5, 5, 5], [10, 10, 20, 20]])).toEqual([[10, 10, 20, 20]]);
  });

  it('turns a box of a shifted page into PDF user space, whole points outwards, and back', () => {
    const page: Rect = [82.4, 96.1, 172.06, 112.59];
    const user = userRectOf(page, SHIFTED);
    expect(user).toEqual([100, 596, 191, 613]);
    expect(pageRectOf([100, 596, 191, 613], SHIFTED)).toEqual([82, 96, 173, 113]);
    expect(pageHeightOf(0, 700, SHIFTED)).toBe(9);
  });

  it('turns a box of a page turned a quarter into user space', () => {
    // A page of 612 × 792 turned by 90°: MuPDF's matrix from user space.
    const turned: Matrix = [0, 1, 1, 0, 0, 0];
    expect(userRectOf([100, 200, 150, 260], turned)).toEqual([200, 100, 260, 150]);
  });

  it('finds no inverse for a flat matrix', () => {
    expect(invertMatrix([0, 0, 0, 0, 1, 1])).toBeNull();
    expect(userRectOf([0, 0, 1, 1], [0, 0, 0, 0, 1, 1])).toBeNull();
  });

  it('tells boxes within a tolerance', () => {
    expect(sameRect([10, 10, 50, 20], [11.5, 9, 51, 21.9], 2)).toBe(true);
    expect(sameRect([10, 10, 50, 20], [13, 10, 50, 20], 2)).toBe(false);
  });

  it('takes the height of the destinations that name one', () => {
    expect(destinationTop({ type: 'XYZ', y: 292 })).toBe(292);
    expect(destinationTop({ type: 'FitBH', y: 40 })).toBe(40);
    expect(destinationTop({ type: 'XYZ', y: Number.NaN })).toBeNull();
    expect(destinationTop({ type: 'Fit', y: 10 })).toBeNull();
  });
});
