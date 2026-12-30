import { describe, expect, it } from 'vitest';
import { creatureWorth } from '../../../src/cutOut/figure/choosePointed';
import { viewOfAll } from '../../../src/cutOut/figure/figureView';
import { togetherWith } from '../../../src/cutOut/figure/gridMask';
import { printBlocks } from '../../../src/cutOut/figure/printBlocks';
import type { Rect } from '../../../src/geometry/rect';

const PAGE = { width: 1024, height: 1024 };
const view = viewOfAll(PAGE, [0, 0, 1024, 1024]);
type Inside = (x: number, y: number) => boolean;
/** Logits of a shape in cells, `sure` of itself. */
const shape = (inside: Inside, sure = 10): Float32Array => Float32Array.from({ length: 256 * 256 }, (_, i) => (inside(i % 256, Math.floor(i / 256)) ? sure : -sure));
const oval = (cx: number, cy: number, rx: number, ry: number): Inside => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const box = (x0: number, y0: number, x1: number, y1: number): Inside => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
/** A creature: a body with legs, which leaves much of the box around it empty. */
const creature: Inside = (x, y) => oval(128, 100, 50, 30)(x, y) || box(90, 110, 98, 180)(x, y) || box(155, 110, 163, 180)(x, y);
const worth = (logits: Float32Array, seen = view): number => creatureWorth(logits, seen) ?? -Infinity;

describe('the reading of a point that is the creature', () => {
  it('is the larger of two sure ones: the creature, not its shield', () => {
    expect(worth(shape(creature))).toBeGreaterThan(worth(shape(oval(120, 100, 12, 14))));
  });

  it('is not the panel it stands in, nor the ground that runs out of the picture, nor a vague lump', () => {
    const own = worth(shape(creature));
    expect(worth(shape(box(40, 40, 216, 216)))).toBeLessThan(own);
    expect(worth(shape((x, y) => y > 150 + 20 * Math.sin(x / 9)))).toBeLessThan(own);
    expect(worth(shape(oval(128, 128, 80, 70), 0.5))).toBeLessThan(own);
  });

  it('is no print, and nothing where the network saw nothing', () => {
    const column: Rect[] = Array.from({ length: 14 }, (_, line) => [300, 200 + line * 40, 720, 230 + line * 40]);
    expect(creatureWorth(shape(box(80, 60, 175, 180)), viewOfAll(PAGE, [0, 0, 1024, 1024], printBlocks(column)))).toBeNull();
    expect(creatureWorth(shape(() => false), view)).toBeNull();
  });

  it('is cut free of a neighbour it does not touch', () => {
    const both = shape((x, y) => creature(x, y) || oval(230, 100, 15, 40)(x, y));
    const own = togetherWith(both, 128 * 4, 100 * 4);
    expect([own[100 * 256 + 128]! > 0, own[170 * 256 + 94]! > 0, own[100 * 256 + 230]! > 0]).toEqual([true, true, false]);
  });
});
