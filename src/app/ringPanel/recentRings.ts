import type { LibraryRing } from '../services/rings/RingLibrary';
import { IRON_RING_ID } from '../tokenLooks/builtInRings';

/** How many rings Appearance settings show in their row; as many of the last chosen are kept. */
export const RINGS_IN_ROW = 10;

/** `recent` once `chosen` replaced `before` as the default ring: the last chosen first (null is "No ring"). */
export function withRecentRing(recent: readonly (string | null)[], chosen: string | null, before: string | null): (string | null)[] {
  return [...new Set([chosen, before, ...recent])].slice(0, RINGS_IN_ROW);
}

/**
 * The rings the row shows: the default ring first, then those chosen before it, the last of them first, then the
 * rings that come with Atlas. Null is "No ring", shown only where it was chosen. A ring that is gone is left out; where
 * the default ring is, iron stands first, which tokens wear then.
 */
export function ringsInRow(defaultRing: string | null, recent: readonly (string | null)[], rings: readonly LibraryRing[]): (LibraryRing | null)[] {
  const byId = new Map(rings.map((ring) => [ring.ring.id, ring]));
  const first = defaultRing === null || byId.has(defaultRing) ? defaultRing : IRON_RING_ID;
  const ids = new Set([first, ...recent, ...rings.filter((ring) => ring.builtIn).map((ring) => ring.ring.id)]);
  return [...ids].flatMap((id) => (id === null ? [null] : byId.get(id) ?? [])).slice(0, RINGS_IN_ROW);
}
