import { isHexColor } from '../utils/hexColor';
import { clamp } from '../utils/math';
import { IRON_RING_ID } from './builtInRings';
import { ART_SCALE, LOOK_SCALE, MAX_EFFECTS, type LookBackground, type LookHolder, type LookOver, type TokenLook } from './lookTypes';
import { arcOf } from './overArc';
import { isAutoVellum, takesAutoVellum } from './lookVellum';
import type { PictureRef, ShownArt, ShownBackground, ShownEffect, ShownLook, ShownOver, ShownRing } from './shownLook';

/** A placed token as a look is resolved for it: its own look and switch, and its live colour. */
export interface LookedToken extends LookHolder {
  readonly ringColor?: string | undefined;
}

/** The ring of `id` as the library has it now; null where it has none (deleted, or not there yet). */
export type RingOf = (id: string) => ShownRing | null;

const WHITE = '#ffffff';

const colourOf = (value: string | undefined): string | null => (isHexColor(value) && value.toLowerCase() !== WHITE ? value : null);

const inScale = (value: number): number => Math.min(LOOK_SCALE.max, Math.max(LOOK_SCALE.min, value));

/** An offset of the art in token diameters. */
const inReach = (value: number): number => clamp(value, -ART_SCALE.max, ART_SCALE.max);

const vault = (path: string): PictureRef => ({ kind: 'vault', path });

/**
 * The ring a token chooses, undefined where nothing does (the default ring then): a ring its own look
 * names, else one its library token's look names, else none where a switch is off. A placed token's
 * switch is a copy for older versions, which a library token with a look keeps true to it on its own
 * switch; it decides only where the library token has no look (one from before looks) or is gone.
 */
function chosenRing(placed: LookHolder, library: LookHolder | null): string | null | undefined {
  if (placed.look?.ring !== undefined) return placed.look.ring;
  if (library?.look?.ring !== undefined) return library.look.ring;
  if (placed.showRing === false && library?.look === undefined) return null;
  return library?.showRing === false ? null : undefined;
}

/**
 * The id of the ring a token asks for, placed over library over the default ring (`null`: none).
 * The ring it shows is another where that one is missing (`resolveShownLook`).
 */
export function wantedRing(placed: LookHolder, library: LookHolder | null, defaultRing: string | null): string | null {
  const chosen = chosenRing(placed, library);
  return chosen === undefined ? defaultRing : chosen;
}

/**
 * The library token whose look a placed token follows: the one its `assetId` names, else, for a token
 * placed before tokens named theirs, the first that shows its art. None where the one it names is gone:
 * another token with the same art is another variant (one picture, several tokens), not its own.
 */
export function lookLibraryOf<T>(
  token: { readonly assetId?: string | undefined; readonly imagePath: string },
  named: (id: string) => T | undefined,
  firstWithArt: (imagePath: string) => T | undefined,
): T | null {
  return (token.assetId === undefined ? firstWithArt(token.imagePath) : named(token.assetId)) ?? null;
}

/** A field of the look a token shows: the placed token's where it changed it, else its library token's. */
function field<K extends keyof TokenLook>(placed: LookHolder, library: LookHolder | null, key: K): TokenLook[K] | undefined {
  const own = placed.look?.[key];
  return own !== undefined ? own : library?.look?.[key];
}

function shownBackground(stored: LookBackground | null | undefined, ring: ShownRing | null): ShownBackground | null {
  if (stored === null) return null;
  // Vellum that came by itself with a ring goes with it, and gives way to a background the ring brings.
  if (stored === undefined || (isAutoVellum(stored) && !takesAutoVellum(ring))) return ring?.background ? { kind: 'picture', picture: ring.background } : null;
  if ('colour' in stored) return { kind: 'colour', colour: stored.colour };
  if ('gradient' in stored) return { kind: 'gradient', colours: stored.gradient };
  return { kind: 'picture', picture: vault(stored.picture) };
}

function shownOver(over: LookOver | null | undefined): ShownOver | null {
  const arc = arcOf(over);
  if (arc) return { kind: 'arc', arc };
  return over && typeof over === 'object' && 'mask' in over ? { kind: 'mask', mask: vault(over.mask) } : null;
}

const OWN_ART: ShownArt = Object.freeze({ picture: null, scale: 1, x: 0, y: 0 });

/**
 * What a token shows (`ShownLook`): its library token's look with what was changed on the placed
 * token over it, over the defaults. A ring that is missing shows as the default ring, and where
 * that is missing too as iron; never an error, never an empty token.
 */
export function resolveShownLook(placed: LookedToken, library: LookHolder | null, defaultRing: string | null, ringOf: RingOf): ShownLook {
  const wanted = wantedRing(placed, library, defaultRing);
  const ring = wanted === null ? null : ringOf(wanted) ?? (defaultRing === null ? null : ringOf(defaultRing) ?? ringOf(IRON_RING_ID));
  const art = field(placed, library, 'art');
  const over = field(placed, library, 'over');
  const effects = (field(placed, library, 'effects') ?? []).slice(0, MAX_EFFECTS).map((effect): ShownEffect => ({
    picture: vault(effect.picture),
    animation: effect.animation ? vault(effect.animation) : null,
    span: inScale(effect.span),
    at: effect.at,
    tinted: effect.tint === true,
  }));
  return {
    ring,
    colour: colourOf(placed.ringColor) ?? colourOf(field(placed, library, 'colour')),
    background: shownBackground(field(placed, library, 'background'), ring),
    art: art ? { picture: vault(art.picture), scale: clamp(art.scale, ART_SCALE.min, ART_SCALE.max), x: inReach(art.x), y: inReach(art.y) } : OWN_ART,
    over: shownOver(over),
    depth: field(placed, library, 'depth') === true,
    effects: [...effects.filter(({ at }) => at === 'behind'), ...effects.filter(({ at }) => at === 'front')],
  };
}

/**
 * The look a placed token takes along where it leaves its library token behind (an encounter, a
 * deleted library token), so it shows without it what it showed with it: the library's look with the
 * placed token's changes over it, and its switch kept true to the ring it shows. Nothing where it shows
 * the same without it.
 */
export function carriedLook(placed: LookHolder, library: LookHolder | null): { look?: TokenLook; showRing?: boolean } {
  const ring = chosenRing(placed, library);
  // A switch the library token's look outdated would decide without it.
  const showRing = ring === undefined ? (placed.showRing === false || undefined) : ring !== null;
  return {
    ...(library?.look && { look: { ...library.look, ...placed.look } }),
    ...(showRing !== undefined && { showRing }),
  };
}

/**
 * The ring switch older versions read off a token: on where its look names a ring, off where it names none,
 * else as it was stored. Placing copies it, and only it, of all that makes the ring.
 */
export function ringSwitchOf({ look, showRing }: LookHolder): boolean | undefined {
  return look?.ring !== undefined ? look.ring !== null : showRing;
}
