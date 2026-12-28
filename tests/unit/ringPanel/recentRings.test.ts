import { describe, expect, it } from 'vitest';
import { RINGS_IN_ROW, ringsInRow, withRecentRing } from '../../../src/app/ringPanel/recentRings';
import type { LibraryRing } from '../../../src/app/services/rings/RingLibrary';
import { BUILT_IN_RING_IDS, builtInRing, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';

const [IRON, SLIM_IRON, WALNUT, SLIM_WALNUT, OAK] = BUILT_IN_RING_IDS as [string, string, string, string, string];
const builtIn = BUILT_IN_RING_IDS.map((id): LibraryRing => ({ ring: builtInRing(id)!, shown: shownBuiltInRing(id)!, builtIn: true, readOnly: true }));
const own = (id: string): LibraryRing => ({ ring: { ...builtInRing(IRON)!, id, name: id }, shown: { ...shownBuiltInRing(IRON)!, id, builtIn: false }, builtIn: false, readOnly: false });
const row = (...args: Parameters<typeof ringsInRow>): (string | null)[] => ringsInRow(...args).map((ring) => ring?.ring.id ?? null);

describe('the rings in the row of Appearance settings', () => {
  it('are Atlas\'s own until one is chosen, the default ring first', () => {
    expect(row(IRON, [], builtIn)).toEqual([IRON, SLIM_IRON, WALNUT, SLIM_WALNUT, OAK]);
    expect(row(OAK, [], [...builtIn, own('crown')])).toEqual([OAK, IRON, SLIM_IRON, WALNUT, SLIM_WALNUT]);
  });

  it('go by when each was chosen, the last one first, a ring of the vault\'s own and none included', () => {
    let recent: (string | null)[] = [];
    let ring: string | null = IRON;
    for (const next of [OAK, 'crown', null, OAK]) {
      recent = withRecentRing(recent, next, ring);
      ring = next;
    }
    expect(row(ring, recent, [...builtIn, own('crown')])).toEqual([OAK, null, 'crown', IRON, SLIM_IRON, WALNUT, SLIM_WALNUT]);
  });

  it('leave out a ring that is gone and show iron first where it was the default', () => {
    expect(row('crown', ['crown', OAK], builtIn)).toEqual([IRON, OAK, SLIM_IRON, WALNUT, SLIM_WALNUT]);
  });

  it('are no more than fit, the ones chosen longest ago left to the panel', () => {
    const crowns = Array.from({ length: 14 }, (_, index) => `crown-${index}`);
    let recent: (string | null)[] = [];
    crowns.forEach((id, index) => { recent = withRecentRing(recent, id, crowns[index - 1] ?? IRON); });
    expect(row(crowns.at(-1)!, recent, [...builtIn, ...crowns.map(own)])).toEqual(crowns.slice(-RINGS_IN_ROW).reverse());
  });
});
