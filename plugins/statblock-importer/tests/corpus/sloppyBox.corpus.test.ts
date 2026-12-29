import { describe, expect, it } from 'vitest';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { sameGround } from '../../src/textReader/teach/boxes/recordParts';
import { judgeSloppy, SLOPPY_KINDS, sloppyBoxes, type SloppyKind, type SloppyResult } from './sloppyBoxes';
import { unknownSetup } from './unknownRun';
import { unknownBooks, wanted } from './unknownTruth';

/**
 * Whether the plugin frames the statblock a user meant by a box drawn wrong, on the books no shipped
 * profile knows, and what a box may never do there: every statblock boxed stands once, and one boxed
 * later moves none boxed before. `sloppyBoxes` draws the boxes. The floors are what the learner
 * reached, less a little for a book more or less on this machine; a box drawn right has a floor of
 * its own. `ATLAS_UNKNOWN_BOOKS=<hash,…>` runs some books and holds no floor. Skipped where no such
 * PDF is on the machine.
 */

/** Shares of all wrong boxes, and of the right ones, framed whole with no stray part, and to the line. */
const FLOORS = { sloppyWhole: 0.76, sloppyExact: 0.54, rightWhole: 0.97 };
/** Boxes drawn one after the other in the check that a later one moves no earlier one. */
const IN_A_ROW = 6;

const only = (process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean);
const books = unknownBooks(only).filter((book) => wanted(book).length > 0);
const results: ({ readonly kind: SloppyKind } & SloppyResult)[] = [];

const share = (of: readonly SloppyResult[], what: keyof SloppyResult): number => of.filter((result) => result[what]).length / Math.max(1, of.length);

describe.skipIf(books.length === 0)('a box drawn in a hurry over a statblock of an unknown book', () => {
  it.each(books.map((book) => [book.hash, book] as const))('%s', async (hash, truth) => {
    const { book: { boxes: book } } = await unknownSetup(truth, [], 0);
    const cases = sloppyBoxes(hash, book.lines, truth.statblocks);
    for (const each of cases) results.push({ kind: each.kind, ...judgeSloppy(each, learnFromBoxes(book, [each.box], []).candidates, book.lines, truth.statblocks) });

    const drawn: BoxedStatblock[] = cases.filter((each) => each.kind === 'off-10').slice(0, IN_A_ROW).map((each) => each.box);
    const framesAfter = drawn.map((_, at) => learnFromBoxes(book, drawn.slice(0, at + 1), []).candidates);
    framesAfter.forEach((candidates, at) => {
      const mine = candidates.filter((candidate) => candidate.box !== undefined);
      for (const own of mine) expect(candidates.filter((other) => sameGround(own, other)), `${hash}: a statblock boxed stands twice after box ${at + 1}`).toHaveLength(1);
      const earlier = (framesAfter[at - 1] ?? []).filter((candidate) => candidate.box !== undefined).map((candidate) => candidate.parts);
      const drawnAnew = drawn[at];
      for (const parts of earlier) if (drawnAnew && !sameGround({ parts }, drawnAnew)) expect(mine.map((candidate) => candidate.parts), `${hash}: box ${at + 1} moved a statblock boxed before`).toContainEqual(parts);
    });
  }, 600_000);

  it.skipIf(only.length > 0)('frames most of them whole, and nearly every box drawn right as it was', () => {
    for (const kind of SLOPPY_KINDS) {
      const own = results.filter((result) => result.kind === kind);
      console.log(`${kind.padEnd(14)} ${String(own.length).padStart(4)} boxes, whole ${(100 * share(own, 'whole')).toFixed(1)} %, to the line ${(100 * share(own, 'exact')).toFixed(1)} %`);
    }
    const [right, sloppy] = [results.filter((result) => result.kind === 'right'), results.filter((result) => result.kind !== 'right')];
    expect(share(right, 'whole')).toBeGreaterThanOrEqual(FLOORS.rightWhole);
    expect(share(sloppy, 'whole')).toBeGreaterThanOrEqual(FLOORS.sloppyWhole);
    expect(share(sloppy, 'exact')).toBeGreaterThanOrEqual(FLOORS.sloppyExact);
  });
});
