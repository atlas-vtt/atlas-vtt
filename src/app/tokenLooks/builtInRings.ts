import ironRingUrl from '../assets/token-ring.webp';
import slimIronRingUrl from '../assets/token-ring-iron-slim.avif';
import oakRingUrl from '../assets/token-ring-oak.avif';
import slimWoodRingUrl from '../assets/token-ring-wood-slim.avif';
import woodRingUrl from '../assets/token-ring-wood.avif';
import ironReliefUrl from '../assets/ring-relief/iron.avif';
import slimIronReliefUrl from '../assets/ring-relief/iron-slim.avif';
import oakReliefUrl from '../assets/ring-relief/oak.avif';
import slimWoodReliefUrl from '../assets/ring-relief/wood-slim.avif';
import woodReliefUrl from '../assets/ring-relief/wood.avif';
import { t, type MessageKey } from '../i18n';
import type { Ring, RingOpening } from './lookTypes';
import type { ShownRing } from './shownLook';

/** The ring of a token whose ring and the default are both missing: always there, never nothing. */
export const IRON_RING_ID = 'atlas:iron';
/** The default ring a new vault starts with (`storeNewVaultDefaults`). */
export const SLIM_IRON_RING_ID = 'atlas:iron-slim';

interface BuiltIn {
  readonly id: string;
  readonly name: MessageKey;
  readonly picture: string;
  /** The picture's form, over the same square: red and green the way each place faces, blue how much light is painted on it (`ringGlsl.ts`). */
  readonly relief: string;
  /** How much it shines in a lamp: 0 not at all. */
  readonly gloss: number;
  /** Measured from the picture by `tokenRingOpening.gpu.test.ts`. */
  readonly opening: RingOpening;
}

/**
 * The rings that come with Atlas, in the order they are offered. Their ids are stored, in the settings and in looks, so
 * the two shown as Stone keep the `iron` they were first called.
 */
const BUILT_IN: readonly BuiltIn[] = [
  { id: IRON_RING_ID, name: 'appearance.tokenRingStone', picture: ironRingUrl, relief: ironReliefUrl, gloss: 0.15, opening: { x: 0, y: -0.048, radius: 0.715 } },
  { id: SLIM_IRON_RING_ID, name: 'appearance.tokenRingStoneSlim', picture: slimIronRingUrl, relief: slimIronReliefUrl, gloss: 0.15, opening: { x: 0, y: 0, radius: 0.82 } },
  { id: 'atlas:wood', name: 'appearance.tokenRingWalnut', picture: woodRingUrl, relief: woodReliefUrl, gloss: 0.18, opening: { x: 0, y: -0.048, radius: 0.715 } },
  { id: 'atlas:wood-slim', name: 'appearance.tokenRingWalnutSlim', picture: slimWoodRingUrl, relief: slimWoodReliefUrl, gloss: 0.18, opening: { x: 0, y: -0.026, radius: 0.825 } },
  { id: 'atlas:oak', name: 'appearance.tokenRingOak', picture: oakRingUrl, relief: oakReliefUrl, gloss: 0.3, opening: { x: 0, y: 0, radius: 0.82 } },
];

const byId = new Map(BUILT_IN.map((ring) => [ring.id, ring]));

export const BUILT_IN_RING_IDS: readonly string[] = BUILT_IN.map(({ id }) => id);

export const isBuiltInRingId = (id: string): boolean => byId.has(id);

/** The address a built-in ring's picture loads from; null for an id that names none. */
export function builtInRingPicture(id: string): string | null {
  return byId.get(id)?.picture ?? null;
}

/** The form of a built-in ring's picture, for drawing it in the light; null for any other ring. */
export function builtInRingRelief(id: string): { readonly picture: string; readonly gloss: number } | null {
  const ring = byId.get(id);
  return ring ? { picture: ring.relief, gloss: ring.gloss } : null;
}

/** The built-in ring as a ring file would hold it, named in Atlas's language; its picture is the address it loads from. */
export function builtInRing(id: string): Ring | null {
  const ring = byId.get(id);
  return ring ? { id, name: t(ring.name), picture: ring.picture, opening: ring.opening, span: 1, colouring: 'recolour' } : null;
}

const shown = new Map(BUILT_IN.map((ring): [string, ShownRing] => [ring.id, Object.freeze({
  id: ring.id,
  builtIn: true,
  picture: Object.freeze({ kind: 'built-in', ringId: ring.id }),
  animation: null,
  opening: ring.opening,
  aspect: 1,
  shape: null,
  span: 1,
  recolours: true,
  background: null,
})]));

/** The built-in ring as a token shows it; the same object every time. */
export function shownBuiltInRing(id: string): ShownRing | null {
  return shown.get(id) ?? null;
}
