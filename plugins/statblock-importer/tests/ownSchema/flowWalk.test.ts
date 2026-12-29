import { beforeAll, describe, expect, it, vi } from 'vitest';
import { wrongIn } from './walk/walk';
import { walkBook } from './walk/walkWorld';
import { standInCanvas } from '../support/letterCanvas';

/**
 * A game master boxes, corrects, takes back and imports statblocks in any order, and their work is where they left it.
 * `ATLAS_WALK_SEED` and `ATLAS_WALKS` walk further: that many walks from that seed on, in place of the few each run does.
 */

const FIRST = Number(process.env.ATLAS_WALK_SEED ?? 1);
const WALKS = Number(process.env.ATLAS_WALKS ?? 3);
const LENGTH = 40;

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  standInCanvas();
});

describe('whatever order a user does things in', () => {
  for (const kind of ['found', 'unfound'] as const) {
    it(`leaves their work where it was, in a book whose statblocks are ${kind} by themselves`, { timeout: 20_000 + 10_000 * WALKS }, async () => {
      expect(await wrongIn(await walkBook(kind), Array.from({ length: WALKS }, (_, at) => FIRST + at), LENGTH)).toBeNull();
    });
  }
});
