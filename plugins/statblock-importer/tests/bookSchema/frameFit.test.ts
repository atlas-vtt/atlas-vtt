import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import { BEASTS, beastPage, noGlyphs, plain, printed } from './printedPage';

const { lines, frames } = beastPage(BEASTS);
const moved = (by: (width: number, height: number) => readonly [number, number, number, number]): { parts: readonly BoxPart[] }[] => frames.map(({ parts }) => ({ parts: parts.map(({ page, rect: [x0, y0, x1, y1] }) => {
  const [left, top, right, bottom] = by(x1 - x0, y1 - y0);
  return { page, rect: [x0 + left, y0 + top, x1 + right, y1 + bottom] as const };
}) }));
const read = (drawn: readonly { parts: readonly BoxPart[]; exact?: boolean }[], page = lines): string[][] => readSchema(printed(page), drawn, noGlyphs).blocks.map(({ items }) => items.map((item) => `${item.label ?? ''}|${item.value}`));

describe('a frame drawn by hand', () => {
  const exact = read(frames);

  it('reads the statblock it was drawn on', () => {
    expect(exact[0]).toEqual(['|Marsh Hound', 'Armour|13 (hide)', 'Hit Points|9 (2d8)', 'Speed|40 ft.', '|ACTIONS', 'Bite|+4 to hit. Damage 1d6+2.']);
  });

  it.each([
    ['right', (w: number) => [0.08 * w, 0, 0.08 * w, 0] as const],
    ['left', (w: number) => [-0.08 * w, 0, -0.08 * w, 0] as const],
    ['too small', (w: number, h: number) => [0.05 * w, 0.05 * h, -0.05 * w, -0.05 * h] as const],
    ['too low, into the next one', (_: number, h: number) => [0, 0.1 * h, 0, 0.1 * h] as const],
    ['too large', (w: number, h: number) => [-0.05 * w, -0.05 * h, 0.05 * w, 0.05 * h] as const],
  ])('reads the same where it lies %s', (_, by) => {
    expect(read(moved(by))).toEqual(exact);
  });

  it('takes no line of the column beside it', () => {
    const beside = lines.filter((line) => line.runs.length > 1).map((line) => ({ x: 245, y: line.y, runs: [plain('running text of the next column goes on')] }));
    expect(read(moved((w) => [0.08 * w, 0, 0.08 * w, 0]), [...lines, ...beside])).toEqual(exact);
  });

  it('is what stands between its edges, further in or out, where the user set them', () => {
    const set = (bottom: number): string[] | undefined => read([{ parts: [{ page: 0, rect: [48, 48, 230, bottom] }], exact: true }, ...frames.slice(1)])[0];
    expect(set(90)).toEqual(['|Marsh Hound', 'Armour|13 (hide)', 'Hit Points|9 (2d8)']);
    expect(set(190)?.filter((line) => line.startsWith('|'))).toEqual(['|Marsh Hound', '|ACTIONS', expect.stringContaining('Cave Crab')]);
  });
});
