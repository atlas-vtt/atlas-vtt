import { Texture } from 'pixi.js';
import type { LookBox } from '../../../tokenLooks/lookLayout';
import type { ArcCut } from '../../../tokenLooks/overArc';
import { tokenRingTint, UNTINTED_RING } from '../../../tokenLooks/ringTint';
import type { PictureRef, ShownLook, ShownRing } from '../../../tokenLooks/shownLook';
import type { Composition } from './composedPictures';
import { gradientPainter } from './lookParts';
import type { LookMotion } from './LookMotion';
import type { RingRelief } from './depth/ringRelief';
import { overflowMask } from './overflowMask';
import { ringTexture, type PictureHold } from './lookPictures';

/** What the parts of one drawing of a look are filled from. */
export interface PartInputs {
  readonly look: ShownLook;
  readonly art: Texture | null;
  readonly artKey: string;
  readonly shape: Texture | null;
  readonly ringPicture: PictureHold | null;
  /** The scene's ring size, which grows the ring alone. */
  readonly ringScale: number;
  readonly tint: number;
  readonly colourTint: number;
  readonly motion: LookMotion;
  readonly hold: (picture: PictureRef) => PictureHold | null;
  /** The form of a ring by its still picture (`ringReliefOf`). */
  readonly reliefOf: (ring: ShownRing, picture: PictureHold) => RingRelief | null | undefined;
  readonly compose: (composition: Composition) => Texture;
}

/** What lies behind the art, over `box`; null for nothing, and while its picture loads. */
export function backgroundFill({ look: { background }, compose, hold }: PartInputs, box: LookBox): { texture: Texture; tint: number } | null {
  if (!background) return null;
  if (background.kind === 'colour') return { texture: Texture.WHITE, tint: tokenRingTint(background.colour) };
  if (background.kind === 'gradient') {
    return { texture: compose({ key: `gradient|${background.colours.join('|')}`, frame: box, picture: gradientPainter(background.colours), cutter: null }), tint: UNTINTED_RING };
  }
  const texture = hold(background.picture)?.texture;
  return texture ? { texture, tint: UNTINTED_RING } : null;
}

/** The ring's picture for the token's colour, moving where it moves; null while none has loaded. */
export const ringFill = ({ look: { ring }, ringPicture, motion, tint }: PartInputs): Texture | null =>
  (ringPicture && ring ? motion.ring(ring, tint) ?? ringTexture(ring, ringPicture, tint) : null);

/** A picture over the art's `box`, opaque where the art comes over the ring: a hand-trimmed slice, a painted mask. */
export function overFill({ look: { over }, compose, hold }: PartInputs, cut: 'mask' | ArcCut, box: LookBox): Texture | null {
  if (cut !== 'mask') return compose(overflowMask(cut, box));
  return over?.kind === 'mask' ? hold(over.mask)?.texture ?? null : null;
}
