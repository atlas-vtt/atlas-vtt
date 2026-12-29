import { beforeAll, describe, expect, it, vi } from 'vitest';
import { standInCanvas } from '../support/letterCanvas';
import { wrongIn } from './walk/walk';
import { walkBook, type WalkKind } from './walk/walkWorld';

/**
 * A game master boxes, corrects, takes back and imports statblocks in any order, and their work is where they left it.
 * `ATLAS_WALK_SEED` and `ATLAS_WALKS` walk further: that many walks from that seed on, in place of the few each run does.
 */

const FIRST = Number(process.env.ATLAS_WALK_SEED ?? 1);
const WALKS = Number(process.env.ATLAS_WALKS ?? 2);
const LENGTH = 40;

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  standInCanvas();
});

const WHERE: readonly (readonly [string, readonly WalkKind[]])[] = [
  ['a book whose statblocks are found by themselves', ['found']],
  ['a book whose statblocks are found once one is boxed', ['unfound']],
  ['a book with numbers no word names', ['pictured']],
  ['a book whose statblocks go on in other columns and on other pages', ['parted']],
  ['two books open over one vault', ['found', 'unfound']],
];

describe('whatever order a user does things in', () => {
  for (const [where, kinds] of WHERE) {
    it(`leaves their work where it was, in ${where}`, { timeout: 20_000 + 10_000 * WALKS }, async () => {
      const books = await Promise.all(kinds.map(walkBook));
      expect(await wrongIn(books, Array.from({ length: WALKS }, (_, at) => FIRST + at), LENGTH)).toBeNull();
    });
  }
});
