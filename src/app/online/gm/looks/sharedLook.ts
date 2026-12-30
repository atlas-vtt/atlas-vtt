import { MAX_LOOK_EFFECTS, SHARED_LOOK_SCALE, type AssetRef, type SharedLook, type SharedLookArt, type SharedLookBackground, type SharedLookEffect, type SharedLookOver, type SharedRing } from '../../protocol/index.ts';
import { IRON_RING_ID } from '../../../tokenLooks/builtInRings';
import { clamp } from '../../../utils/math';
import type { ShownBackground, ShownLook, ShownRing } from '../../../tokenLooks/shownLook';
import { hexColour } from '../scenePicture.ts';
import type { PictureOf } from './lookPictures.ts';

/** A look as players are sent it: its ring (a built-in ring's id, an own ring whole, or none) and the rest. */
export interface LookParts {
  readonly ring: string | SharedRing | null;
  readonly rest: Omit<SharedLook, 'ring'>;
}

/** Fractions as players are sent them: finer than any screen shows; more digits only cost bytes. */
const fine = (value: number): number => Math.round(value * 1e4) / 1e4;
const scale = (value: number): number => fine(clamp(value, SHARED_LOOK_SCALE.min, SHARED_LOOK_SCALE.max));
const offset = (value: number): number => fine(clamp(value, -SHARED_LOOK_SCALE.max, SHARED_LOOK_SCALE.max));
/** A length that must stay above 0, at most the farthest anything of a token reaches. */
const length = (value: number): number => fine(clamp(value, 1e-4, SHARED_LOOK_SCALE.max));

/** Reads a look's pictures; `pending` turns true where one is still being read. */
class Pictures {
  pending = false;

  constructor(private readonly of: PictureOf) {}

  get(picture: ShownRing['picture'] | null, moving = false): AssetRef | null {
    if (picture === null) return null;
    const ref = this.of(picture, moving);
    if (ref === undefined) this.pending = true;
    return ref ?? null;
  }
}

/** An own ring as players draw it; null where its picture cannot be sent. Its background is the look's (`ShownLook.background`). */
function sharedRing(ring: ShownRing, pictures: Pictures): SharedRing | null {
  const picture = pictures.get(ring.picture);
  if (picture === null) return null;
  const animation = pictures.get(ring.animation, true);
  const shape = pictures.get(ring.shape);
  const { x, y, radius, reach } = ring.opening;
  return {
    picture, ...(animation && { animation }), ...(shape && { shape }),
    opening: { x: offset(x), y: offset(y), radius: length(radius), ...(reach !== undefined && { reach: length(reach) }) },
    aspect: length(ring.aspect), span: scale(ring.span), recolours: ring.recolours,
  };
}

function sharedBackground(background: ShownBackground | null, pictures: Pictures): SharedLookBackground | null {
  if (background === null) return null;
  if (background.kind === 'colour') {
    const colour = hexColour(background.colour);
    return colour === null ? null : { colour };
  }
  if (background.kind === 'gradient') {
    const [from, to] = background.colours.map(hexColour);
    return from && to ? { gradient: [from, to] } : null;
  }
  const picture = pictures.get(background.picture);
  return picture && { picture };
}

/** Whether whole art is longer than a page draws: held to its range, it would lie at another size and place than on the GM's map. */
const isTooLong = ({ art }: ShownLook): boolean => art.picture !== null && art.scale > SHARED_LOOK_SCALE.max;

/** The art where it is not the token's own at its own size; null where a whole picture cannot be sent, so the token's own art shows. */
function sharedArt(look: ShownLook, pictures: Pictures): SharedLookArt | null {
  const { art } = look;
  if (isTooLong(look)) return null;
  const picture = pictures.get(art.picture);
  if (art.picture !== null && picture === null) return null;
  if (picture === null && art.scale === 1 && art.x === 0 && art.y === 0) return null;
  return { ...(picture && { picture }), scale: scale(art.scale), x: offset(art.x), y: offset(art.y) };
}

function sharedOver(look: ShownLook, pictures: Pictures): SharedLookOver | null {
  const { over } = look;
  // Said of art that is not sent, it would raise the corners of the token's own.
  if (over === null || isTooLong(look)) return null;
  if (over.kind === 'arc') return { at: over.arc.at, width: over.arc.width, ...(over.arc.erasures && { erasures: over.arc.erasures }) };
  const mask = pictures.get(over.mask);
  return mask && { mask };
}

function sharedEffects({ effects }: ShownLook, pictures: Pictures): SharedLookEffect[] {
  return effects.slice(0, MAX_LOOK_EFFECTS).flatMap((effect): SharedLookEffect[] => {
    const picture = pictures.get(effect.picture);
    const animation = pictures.get(effect.animation, true);
    return picture === null ? [] : [{ picture, ...(animation && { animation }), span: scale(effect.span), at: effect.at, ...(effect.tinted && { tint: true as const }) }];
  });
}

/**
 * A look as players are sent it (`SharedLook`): every picture by its reference (`pictureOf`), a built-in ring by its id,
 * never a path or a name. A part whose picture cannot be sent is left out (an own ring then shows as Atlas's own); `pending`
 * while a picture is still being read, and `plain` for a look drawn as Atlas always drew a token: Atlas's own ring or
 * none around the token's own art, which `SharedToken.ring` says alone. The token's colour is not part of it.
 */
export function lookParts(look: ShownLook, pictureOf: PictureOf): LookParts | 'pending' | 'plain' {
  const pictures = new Pictures(pictureOf);
  const own = look.ring === null || look.ring.builtIn ? null : sharedRing(look.ring, pictures);
  const ring = look.ring === null ? null : look.ring.builtIn ? look.ring.id : own ?? IRON_RING_ID;
  const background = sharedBackground(look.background, pictures);
  const art = sharedArt(look, pictures);
  const over = sharedOver(look, pictures);
  const effects = sharedEffects(look, pictures);
  if (pictures.pending) return 'pending';
  const rest = { ...(background && { background }), ...(art && { art }), ...(over && { over }), ...(look.depth && { depth: true as const }), ...(effects.length > 0 && { effects }) };
  return (ring === null || ring === IRON_RING_ID) && Object.keys(rest).length === 0 ? 'plain' : { ring, rest };
}
