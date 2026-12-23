import { describe, expect, it } from 'vitest';
import { collectionVerdict, type CollectionVerdict } from '../../src/atlas/bookSyncSteps';

const COLLECTIONS = new Set(['c1', 'c3']);

const MEMORIES = {
  'never seen': undefined,
  settled: { chosen: false, given: null },
  chosen: { chosen: true, given: null },
  'given c1': { chosen: false, given: 'c1' },
} as const;

type Place = 'none' | 'c1' | 'c3' | 'gone';
type Outcome = 'agreed' | 'given' | `in ${'none' | 'c1' | 'c3'}` | `take ${'c1' | 'c3'}`;

const TABLE: readonly (readonly [importer: Place, atlas: Place | 'not held', outcomes: readonly [Outcome, Outcome, Outcome, Outcome]])[] = [
  ['none', 'not held', ['in none', 'in none', 'in none', 'in none']],
  ['c1', 'not held', ['in c1', 'in c1', 'in c1', 'in c1']],
  ['c3', 'not held', ['in c3', 'in c3', 'in c3', 'in c3']],
  ['gone', 'not held', ['in none', 'in none', 'in none', 'in none']],
  ['none', 'c1', ['take c1', 'take c1', 'take c1', 'given']],
  ['c1', 'c1', ['agreed', 'agreed', 'agreed', 'agreed']],
  ['c3', 'c1', ['in c3', 'take c1', 'in c3', 'given']],
  ['gone', 'c1', ['take c1', 'take c1', 'take c1', 'given']],
  ['none', 'c3', ['take c3', 'take c3', 'take c3', 'take c3']],
  ['c1', 'c3', ['in c1', 'take c3', 'in c1', 'take c3']],
  ['c3', 'c3', ['agreed', 'agreed', 'agreed', 'agreed']],
  ['gone', 'c3', ['take c3', 'take c3', 'take c3', 'take c3']],
  ['none', 'gone', ['in none', 'in none', 'in none', 'in none']],
  ['c1', 'gone', ['in c1', 'in none', 'in c1', 'in none']],
  ['c3', 'gone', ['in c3', 'in none', 'in c3', 'in none']],
  ['gone', 'gone', ['in none', 'in none', 'in none', 'in none']],
];

const valueOf = (place: Place | 'not held'): string | null => (place === 'none' || place === 'not held' ? null : place);

function outcomeOf(verdict: CollectionVerdict): Outcome {
  if (verdict.kind === 'handIn') return `in ${verdict.collectionId ?? 'none'}` as Outcome;
  if (verdict.kind === 'take') return `take ${verdict.collectionId}` as Outcome;
  return verdict.kind;
}

// Atlas's `gone`: a collection it no longer lists (renamed or deleted), where it still holds the book until it places it.
describe('who sets a book\'s collection, Atlas having c1 (its default) and c3', () => {
  for (const [importer, atlas, outcomes] of TABLE) {
    it(`the importer's ${importer}, Atlas's ${atlas}`, () => {
      const got = Object.values(MEMORIES).map((memory) => outcomeOf(collectionVerdict(valueOf(importer), valueOf(atlas), memory, COLLECTIONS)));
      expect(Object.fromEntries(Object.keys(MEMORIES).map((memory, at) => [memory, got[at]]))).toEqual(Object.fromEntries(Object.keys(MEMORIES).map((memory, at) => [memory, outcomes[at]])));
    });
  }
});
