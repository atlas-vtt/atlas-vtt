import type { Texture } from 'pixi.js';
import { IRON_RING_ID, shownBuiltInRing } from '../../tokenLooks/builtInRings';
import { lookSource } from '../../tokenLooks/lookSource';
import { UNTINTED_RING } from '../../tokenLooks/ringTint';
import type { ShownRing } from '../../tokenLooks/shownLook';
import { holdPicture, ringTexture, type PictureHold } from './look/lookPictures';

/** The default ring's picture, held for the session as it changes: previews and the players' page draw it at once. */
let held: { url: string; hold: PictureHold } | null = null;

/** The ring a token without any choice wears: the default ring, iron where the default is none. */
function drawnRing(): ShownRing {
  return lookSource.defaultRing() ?? shownBuiltInRing(IRON_RING_ID)!;
}

function holdDefault(): { ring: ShownRing; hold: PictureHold } | null {
  const ring = drawnRing();
  const url = lookSource.pictureUrl(ring.picture);
  if (url === null) return null;
  if (held?.url !== url) {
    const previous = held;
    held = { url, hold: holdPicture(url) };
    previous?.hold.release();
  }
  return { ring, hold: held.hold };
}

/** The texture of the default ring drawn in `tint`, or null until it has loaded. */
export function loadedTokenRingTexture(tint: number = UNTINTED_RING): Texture | null {
  const ring = holdDefault();
  return ring && ringTexture(ring.ring, ring.hold, tint);
}

/** A hold of its own on the default ring's picture as it is now, for whatever draws it; null where it has none. */
export function holdDefaultRingPicture(): PictureHold | null {
  const url = lookSource.pictureUrl(drawnRing().picture);
  return url === null ? null : holdPicture(url);
}

/** Loads the default ring once; resolves to null when it cannot be loaded. */
export async function loadTokenRingTexture(tint: number = UNTINTED_RING): Promise<Texture | null> {
  const ring = holdDefault();
  if (!ring) return null;
  await ring.hold.settled;
  return ringTexture(ring.ring, ring.hold, tint);
}
