import { beforeAll, describe, expect, it, vi } from 'vitest';
import { walk, wrongIn } from './walk/walk';
import type { Step } from './walk/walkSteps';
import { walkBook } from './walk/walkWorld';

/**
 * A game master boxes, corrects, takes back and imports statblocks in any order, and their work is where they left it.
 * `ATLAS_WALK_SEED` and `ATLAS_WALKS` walk further: that many walks from that seed on, in place of the few each run does.
 */

const FIRST = Number(process.env.ATLAS_WALK_SEED ?? 1);
const WALKS = Number(process.env.ATLAS_WALKS ?? 3);
const LENGTH = 40;

/** Walks that once went wrong, by the shortest steps that did, in the book whose statblocks are found once one is boxed. */
const WENT_WRONG: readonly (readonly [string, readonly Step[]])[] = [
  ['a value typed on a line that a word said since took off the sheet had no line once its statblock was removed and brought back', [['boxes', 0.625, 0.39, 0.387, 0.524, 0.805], ['editsSheet', 0.385, 0.98, 0.924, 0.362, 0.556], ['marksWords', 0.897, 0.806, 0.425, 0.841, 0.106], ['removes', 0.395, 0.43, 0.23, 0.83, 0.81], ['undoes', 0.501, 0.261, 0.058, 0.959, 0.607]]],
];

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('whatever order a user does things in', () => {
  it.each(WENT_WRONG)('is not as it was when %s', async (_what, steps) => {
    expect(await walk(await walkBook('unfound'), steps)).toBeNull();
  });

  for (const kind of ['found', 'unfound'] as const) {
    it(`leaves their work where it was, in a book whose statblocks are ${kind} by themselves`, { timeout: 20_000 + 10_000 * WALKS }, async () => {
      expect(await wrongIn(await walkBook(kind), Array.from({ length: WALKS }, (_, at) => FIRST + at), LENGTH)).toBeNull();
    });
  }
});
