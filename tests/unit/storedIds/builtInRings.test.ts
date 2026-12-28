/**
 * The built-in ring ids. Looks name the ring a token wears by its id (`look.ring` on library tokens and
 * placed ones, in record files, map files and encounters), and the default ring setting stores one.
 */
import { describe, it } from 'vitest';
import { BUILT_IN_RING_IDS } from '../../../src/app/tokenLooks/builtInRings';
import { expectStoredIds } from './storedIdList';

describe('built-in ring ids', () => {
  it('keeps every one', () => {
    expectStoredIds(
      { what: 'Built-in ring ids', namedBy: 'Token looks (`look.ring` in record, map and encounter files) and the default ring setting (`tokenRing` in data.json)' },
      BUILT_IN_RING_IDS,
      ['atlas:iron', 'atlas:iron-slim', 'atlas:wood', 'atlas:wood-slim', 'atlas:oak'],
    );
  });
});
