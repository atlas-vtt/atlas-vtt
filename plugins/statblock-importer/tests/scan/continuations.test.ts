import { describe, expect, it } from 'vitest';
import { attachContinuations, type ScannedFrame } from '../../src/scan/continuations';
import type { Rect, ScanPart } from '../../src/scan/scanTypes';

function part(rect: Rect, lines: readonly string[], role: ScanPart['role'] = 'column'): ScanPart {
  return { role, rect, layer: [], ocr: lines.map((text, index) => ({ text, x0: rect.x0, y0: rect.y0 + index * 50, x1: rect.x1, y1: rect.y0 + index * 50 + 30, baseline: rect.y0 + index * 50 + 30, words: [] })) };
}

function frame(rect: Rect, lines: readonly string[], continuation: boolean): ScannedFrame {
  return { page: 7, rect, scale: 2, parts: [part(rect, lines)], continuation };
}

const LEFT = { x0: 200, y0: 300, x1: 1150, y1: 2800 };
const RIGHT_TOP = { x0: 1300, y0: 300, x1: 2250, y1: 1200 };
const RIGHT_BOTTOM = { x0: 1300, y0: 1400, x1: 2250, y1: 2800 };

describe('frames no anchor claimed', () => {
  const statblock = frame(LEFT, ['OGRE', 'AC 11 Initiative -1 (9)', 'HP 68 (8d10 + 24)'], false);

  it('continue the statblock before them when they read like the body of one', () => {
    const runOn = frame(RIGHT_TOP, ['Greatclub. Melee Attack Roll: +6, reach 5 ft. Hit: 13 (2d8 + 4)', 'Bludgeoning damage.'], true);
    const [box, ...others] = attachContinuations([statblock, runOn]);
    expect(others).toEqual([]);
    expect(box).toMatchObject({ page: 7, rect: LEFT, scale: 2 });
    expect(box?.unanchored).toBeUndefined();
    expect(box?.parts.map((each) => [each.role, each.rect, each.continued])).toEqual([['column', LEFT, undefined], ['column', RIGHT_TOP, true]]);
    expect(box?.parts[1]?.ocr.map((line) => line.text)).toEqual(runOn.parts[0]?.ocr.map((line) => line.text));
  });

  it('are statblocks of their own when they read an armour class', () => {
    const own = frame(RIGHT_TOP, ['FROG', 'Tiny Beast, Unaligned', 'AC 11 Initiative +1 (11)'], true);
    const boxes = attachContinuations([statblock, own]);
    expect(boxes.map((box) => [box.rect, box.unanchored, box.parts.length])).toEqual([[LEFT, undefined, 1], [RIGHT_TOP, true, 1]]);
  });

  it('are dropped when they hold anything else', () => {
    const sidebar = frame(RIGHT_TOP, ['Ogres in the Hills', 'Ogres gather where the herds are fat.'], true);
    expect(attachContinuations([statblock, sidebar])).toEqual([{ page: 7, rect: LEFT, scale: 2, parts: statblock.parts }]);
  });

  it('are dropped when no statblock stands before them', () => {
    const above = frame({ ...RIGHT_TOP, x0: 200, x1: 1150, y0: 100, y1: 250 }, ['Hit: 13 (2d8 + 4) Bludgeoning damage.'], true);
    expect(attachContinuations([above, statblock]).map((box) => box.parts.length)).toEqual([1]);
  });

  it('go to the statblock above them in their own column before one in a column further left', () => {
    const upper = frame(RIGHT_TOP, ['BAT', 'AC 12 Initiative +2 (12)'], false);
    const runOn = frame(RIGHT_BOTTOM, ['Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 1 Piercing damage.'], true);
    const boxes = attachContinuations([statblock, upper, runOn]);
    expect(boxes.map((box) => box.parts.length)).toEqual([1, 2]);
  });

  it('take their header band along as a column', () => {
    const wide: ScannedFrame = { page: 7, rect: RIGHT_TOP, scale: 2, continuation: true, parts: [part({ ...RIGHT_TOP, y1: 400 }, ['Legendary Actions'], 'header'), part({ ...RIGHT_TOP, y0: 400 }, ['Legendary Action Uses: 3.'])] };
    const [box] = attachContinuations([statblock, wide]);
    expect(box?.parts.map((each) => [each.role, each.continued])).toEqual([['column', undefined], ['column', true], ['column', true]]);
  });
});
