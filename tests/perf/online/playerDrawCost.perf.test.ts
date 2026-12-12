import { describe, expect, it } from 'vitest';
import { annotationList } from '../../../src/app/annotations/annotationList';
import { drawingInk } from '../../../src/app/annotations/drawingInk';
import { playerDrawing } from '../../../src/app/online/gm/drawCheck.ts';
import { seeThroughWeight } from '../../../src/app/online/gm/drawCost.ts';
import { MAX_PLAYER_SEE_THROUGH_POINTS } from '../../../src/app/online/protocol/index.ts';
import { CELL, LOOK } from '../../unit/online/gm/drawTable.ts';

type Pair = readonly [number, number];

/** Points anywhere on the map, the same at every run. */
function scribble(count: number, seed = 7): Pair[] {
  let state = seed;
  const random = (): number => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return Array.from({ length: count }, (): Pair => [Math.round(random() * 190000) / 100, Math.round(random() * 140000) / 100]);
}

describe('player see-through drawing cost', () => {
  it('builds the dearest see-through stroke a player may make in a few milliseconds', () => {
    const made = playerDrawing('pen', scribble(MAX_PLAYER_SEE_THROUGH_POINTS).map(([x, y]) => ({ x, y })), false, { ...LOOK, size: 'xl', seeThrough: true }, CELL);
    const [drawing] = annotationList({ drawings: { d: { id: 'd', kind: 'drawing', timestamp: 0, ...made!, points: [...made!.points] } }, texts: {} });
    if (drawing?.kind !== 'drawing') throw new Error('no drawing');
    expect(seeThroughWeight(drawing)).toBe(MAX_PLAYER_SEE_THROUGH_POINTS);
    drawingInk(drawing, 0.5);
    const started = performance.now();
    drawingInk(drawing, 0.5);
    // Seven on the machine this was written on; far from the seconds of the stroke without a limit, on any.
    expect(performance.now() - started).toBeLessThan(100);
  });
});
