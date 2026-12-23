import { describe, expect, it } from 'vitest';
import { editBox, LEAST_SIDE } from '../../src/read/boxEdit';
import { pointIn } from '../../src/read/spreads';

const PAGE = { width: 600, height: 800 };

describe('a square moved on its page', () => {
  it('goes where the pointer went, at its size', () => {
    expect(editBox([100, 100, 160, 160], 'move', { x: 120, y: 130 }, { x: 170, y: 110 }, PAGE)).toEqual([150, 80, 210, 140]);
  });

  it('stops at the page\'s edges', () => {
    expect(editBox([100, 100, 160, 160], 'move', { x: 0, y: 0 }, { x: 900, y: -300 }, PAGE)).toEqual([540, 0, 600, 60]);
    expect(editBox([100, 700, 160, 760], 'move', { x: 0, y: 0 }, { x: -500, y: 500 }, PAGE)).toEqual([0, 740, 60, 800]);
  });
});

describe('a square resized by a corner', () => {
  it('keeps the corner across from the one held, and stays square by the longer side of the drag', () => {
    expect(editBox([100, 100, 160, 160], 'se', { x: 160, y: 160 }, { x: 200, y: 170 }, PAGE)).toEqual([100, 100, 200, 200]);
    expect(editBox([100, 100, 160, 160], 'nw', { x: 100, y: 100 }, { x: 80, y: 95 }, PAGE)).toEqual([80, 80, 160, 160]);
    expect(editBox([100, 100, 160, 160], 'ne', { x: 160, y: 100 }, { x: 160, y: 60 }, PAGE)).toEqual([100, 60, 200, 160]);
    expect(editBox([100, 100, 160, 160], 'sw', { x: 100, y: 160 }, { x: 130, y: 170 }, PAGE)).toEqual([90, 100, 160, 170]);
  });

  it('shrinks no smaller than the least side, and never turns over its anchor', () => {
    expect(editBox([100, 100, 160, 160], 'se', { x: 160, y: 160 }, { x: 0, y: 0 }, PAGE)).toEqual([100, 100, 100 + LEAST_SIDE, 100 + LEAST_SIDE]);
    expect(editBox([100, 100, 160, 160], 'nw', { x: 100, y: 100 }, { x: 400, y: 400 }, PAGE)).toEqual([160 - LEAST_SIDE, 160 - LEAST_SIDE, 160, 160]);
  });

  it('grows no larger than the page leaves room for', () => {
    expect(editBox([500, 100, 560, 160], 'se', { x: 560, y: 160 }, { x: 900, y: 500 }, PAGE)).toEqual([500, 100, 600, 200]);
    expect(editBox([20, 40, 80, 100], 'nw', { x: 20, y: 40 }, { x: -300, y: -300 }, PAGE)).toEqual([0, 20, 80, 100]);
  });
});

describe('a box of any shape held on its page', () => {
  it('moves at its own width and height, and stops at the page\'s edges', () => {
    expect(editBox([100, 100, 300, 160], 'move', { x: 0, y: 0 }, { x: 50, y: -20 }, PAGE, 'free')).toEqual([150, 80, 350, 140]);
    expect(editBox([100, 100, 300, 160], 'move', { x: 0, y: 0 }, { x: 900, y: 900 }, PAGE, 'free')).toEqual([400, 740, 600, 800]);
  });

  it('follows the corner held each way apart, the corner across from it staying', () => {
    expect(editBox([100, 100, 300, 160], 'se', { x: 300, y: 160 }, { x: 350, y: 400 }, PAGE, 'free')).toEqual([100, 100, 350, 400]);
    expect(editBox([100, 100, 300, 160], 'nw', { x: 100, y: 100 }, { x: 40, y: 130 }, PAGE, 'free')).toEqual([40, 130, 300, 160]);
  });

  it('keeps the least side each way, never turns over, and stays on the page', () => {
    expect(editBox([100, 100, 300, 160], 'se', { x: 300, y: 160 }, { x: 0, y: 0 }, PAGE, 'free')).toEqual([100, 100, 100 + LEAST_SIDE, 100 + LEAST_SIDE]);
    expect(editBox([100, 100, 300, 160], 'ne', { x: 300, y: 100 }, { x: 900, y: -500 }, PAGE, 'free')).toEqual([100, 0, 600, 160]);
  });
});

describe('a point picked on a page', () => {
  it('is the same point of the page however far the page is zoomed', () => {
    const fit = { left: 40, top: 20, width: 300, height: 400 };
    const zoomed = { left: -260, top: -380, width: 900, height: 1200 };
    expect(pointIn({ x: 40 + 150, y: 20 + 100 }, fit, PAGE)).toEqual({ x: 300, y: 200 });
    expect(pointIn({ x: -260 + 450, y: -380 + 300 }, zoomed, PAGE)).toEqual({ x: 300, y: 200 });
  });
});
