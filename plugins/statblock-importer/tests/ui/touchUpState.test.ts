import { describe, expect, it } from 'vitest';
import type { CutChoice, CutMark } from '../../src/cutOut/cutChoice';
import { keptStroke } from '../../src/ui/cut/strokePoints';
import { BRUSH, brushSize, brushStep, NO_STEPS, touchUp, type TouchUpAction, type TouchUpSteps } from '../../src/ui/cut/touchUpState';

const mark = (x: number): CutMark => ({ keep: true, radius: 4, points: [x, x] });

/** The strokes left after each action, by their first point. */
function after(from: CutChoice, actions: readonly TouchUpAction[]): number[][] {
  let cut = from;
  let steps: TouchUpSteps = NO_STEPS;
  return actions.map((action) => {
    const next = touchUp(cut, steps, action);
    if (next) [cut, steps] = [next.cut, next.steps];
    return (cut.marks ?? []).map(({ points }) => points[0] ?? 0);
  });
}

const stroke = (x: number): TouchUpAction => ({ type: 'stroke', mark: mark(x) });

describe('a figure touched up', () => {
  it('takes strokes back one by one and makes them again, until a new one is drawn', () => {
    expect(after({}, [stroke(1), stroke(2), { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'redo' }, stroke(3), { type: 'redo' }])).toEqual([[1], [1, 2], [1], [], [], [1], [1, 3], [1, 3]]);
  });

  it('starts over in one step, which Undo takes back whole', () => {
    expect(after({ marks: [mark(1), mark(2)] }, [{ type: 'startOver' }, { type: 'undo' }])).toEqual([[], [1, 2]]);
  });

  it('takes back strokes of an earlier visit too, the last one first', () => {
    expect(after({ marks: [mark(1), mark(2)] }, [{ type: 'undo' }, { type: 'undo' }, { type: 'redo' }])).toEqual([[1], [], [1]]);
  });

  it('stays the creature pointed at, whatever is done', () => {
    const at = { x: 3, y: 4 };
    const stroked = touchUp({ at }, NO_STEPS, stroke(1))!;
    const undone = touchUp(stroked.cut, stroked.steps, { type: 'undo' })!;
    const cuts = [stroked, undone, touchUp(undone.cut, undone.steps, { type: 'redo' })!, touchUp(stroked.cut, NO_STEPS, { type: 'startOver' })!].map(({ cut }) => cut);
    expect(cuts).toEqual([{ at, marks: [mark(1)] }, { at }, { at, marks: [mark(1)] }, { at }]);
  });

  it('changes nothing where there is nothing to do', () => {
    expect((['undo', 'redo', 'startOver'] as const).map((type) => touchUp({}, NO_STEPS, { type }))).toEqual([null, null, null]);
  });
});

describe('the brush', () => {
  it('runs from its least to its greatest width along the slider, each step the same share wider, and no further', () => {
    expect([brushSize(0), brushSize(100), brushSize(-20), brushSize(140)]).toEqual([BRUSH.least, BRUSH.most, BRUSH.least, BRUSH.most]);
    // A step of the arrow keys is never lost to rounding.
    expect([0, 1, 2, 10, 40, 75].map((step) => brushStep(brushSize(step)))).toEqual([0, 1, 2, 10, 40, 75]);
  });

  it('keeps a long stroke as a few points in tenths of a point, no further off than can be seen', () => {
    const points = Array.from({ length: 200 }, (_, at) => [at / 2, 10 + Math.sin(at / 3) * 0.05]).flat();
    const kept = keptStroke({ keep: false, radius: 3.14159, points });
    expect(kept).toEqual({ keep: false, radius: 3.1, points: [0, 10, 99.5, 10] });
  });

  it('keeps a click as the stroke of one point it is', () => {
    expect(keptStroke({ keep: true, radius: 2, points: [12.34, 5.67] }).points).toEqual([12.3, 5.7]);
  });
});
