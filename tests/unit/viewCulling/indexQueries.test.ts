import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { PinNameLabel } from '../../../src/app/pixi/pinNameLabel';
import { pinNameBoxes } from '../../../src/app/pixi/pinNameLayout';
import { MarkPoints } from '../../../src/app/pixi/viewCulling/MarkPoints';
import type { Box } from '../../../src/app/vision/polygonBounds';
import { inRecordOrder } from '../../../src/app/utils/recordOrder';
import { random } from '../../helpers/hashCorpus';
import { selectionHarness, tokenSprite } from '../../helpers/selectionManagerHarness';

const marks = (): MarkPoints => new MarkPoints({ cull: () => undefined, reach: () => 0 });

describe('marks found near a point', () => {
  it('finds every mark within the radius as a loop over all of them does, while marks come, move and go', () => {
    const rand = random(5);
    const index = marks();
    const placed = new Map<string, { x: number; y: number }>();
    for (let step = 0; step < 2000; step++) {
      const id = `m${Math.floor(rand() * 150)}`;
      if (rand() < 0.2) {
        index.delete(id);
        placed.delete(id);
      } else {
        const at = { x: rand() * 5000, y: rand() * 5000 };
        index.set(id, at);
        placed.set(id, at);
      }
      const point = { x: rand() * 5000, y: rand() * 5000 };
      const radius = [5, 40, 300][step % 3]!;
      const brute = [...placed].filter(([, at]) => Math.abs(at.x - point.x) <= radius && Math.abs(at.y - point.y) <= radius).map(([key]) => key);
      expect(index.near(point, radius).sort()).toEqual(brute.sort());
    }
  });
});

describe('keys in the order their record lists them', () => {
  it('orders what an index found as a loop over the record meets it, keys it lacks last', () => {
    const record = { c: 1, a: 2, b: 3 };
    expect(inRecordOrder(record, ['b', 'zz', 'c', 'a'])).toEqual(['c', 'a', 'b', 'zz']);
    expect(inRecordOrder({ ...record, d: 4 }, ['d', 'c'])).toEqual(['c', 'd']);
  });
});

describe('names laid out over every pin, drawn or not', () => {
  /** A pin group at (x, y) of a badge 40 px across at scale 1, culled or not. */
  function pin(x: number, y: number, culled = false): Container {
    const group = new Container();
    group.position.set(x, y);
    group.renderable = !culled;
    return group;
  }

  /** A name 60 units wide right under its pin's badge, as `PinNameLabel.box` gives it. */
  const name = (): Pick<PinNameLabel, 'box'> => ({ box: () => ({ left: -30, top: 22, right: 30, bottom: 34 }) });

  it('lets a left out pin\'s badge hide a drawn one\'s name as it would were the pin drawn', () => {
    const names = new Map([['drawn', name()], ['left', name()]]) as unknown as Map<string, PinNameLabel>;
    // Each badge sits on the other's name.
    const groups = { drawn: pin(0, 0), left: pin(0, 35, true) };
    expect([...pinNameBoxes(names, groups, 1, 1, 10_000)]).toEqual(['left']);
    groups.left.renderable = true;
    expect([...pinNameBoxes(names, groups, 1, 1, 10_000)]).toEqual(['left']);
  });
});

describe('a marquee and the token index', () => {
  it('asks the index for the tokens where it reaches and tests only those', () => {
    const asked: Box[] = [];
    const tokens = { near: tokenSprite(100, 100, true), alsoInside: tokenSprite(120, 120, true) };
    // The index found one of the two: the marquee takes no token the index did not find.
    const { store, drag } = selectionHarness({ tokens, near: (box) => (asked.push(box), ['near']) });
    drag([50, 50], [200, 200]);
    expect(store.getState().selectedIds).toEqual(['near']);
    expect(asked).toEqual([{ minX: 50, minY: 50, maxX: 200, maxY: 200 }]);
  });
});
