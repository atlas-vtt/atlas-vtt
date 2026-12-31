import type { PictureCircle } from '../../atlas/tokenRing';
import { pictureBlobOf } from './pictures';

/**
 * The art of a token for a statblock without a picture: its initials on a ground of its own colour. The colour comes from
 * the statblock's id, so its token keeps it and its neighbours differ. The drawing needs a canvas, and so runs in the window.
 */
export interface InitialsArt {
  readonly kind: 'initials';
  readonly letters: string;
  /** What its colour is told by. */
  readonly seed: string;
  /** Where the ring over it leaves its picture open; the whole picture without one. */
  readonly opening?: PictureCircle;
}

const WHOLE: PictureCircle = { x: 0.5, y: 0.5, radius: 0.5 };
/** Letter height as a share of the opening, by the number of letters. */
const LETTER_SHARE = [0.56, 0.46, 0.36] as const;
/** The letters' widest run as a share of the opening. */
const MAX_WIDTH_SHARE = 0.7;

/** A hue from a seed (FNV-1a): the same seed gives the same hue, near seeds give far hues. */
export function initialsHue(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index++) hash = Math.imul(hash ^ seed.charCodeAt(index), 0x01000193);
  return (hash >>> 0) % 360;
}

/** `art` drawn as a PNG `side` pixels wide: a muted dark ground and pale letters of one hue, which read on any map, centred in the ring's opening. */
export async function drawInitials({ letters, seed, opening = WHOLE }: InitialsArt, side: number): Promise<ArrayBuffer> {
  const hue = initialsHue(seed);
  const text = letters || '?';
  return (await pictureBlobOf(side, side, (context) => {
    context.fillStyle = `hsl(${hue} 30% 26%)`;
    context.fillRect(0, 0, side, side);
    context.fillStyle = `hsl(${hue} 35% 88%)`;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    const across = 2 * opening.radius * side;
    const font = (size: number): string => `600 ${Math.round(size)}px Georgia, 'Times New Roman', serif`;
    const wanted = across * (LETTER_SHARE[text.length - 1] ?? LETTER_SHARE[2]);
    context.font = font(wanted);
    // Wide letters ("MW") are set smaller, so every token's letters stand inside its ring.
    context.font = font(Math.min(wanted, (wanted * across * MAX_WIDTH_SHARE) / context.measureText(text).width));
    // Centred by the letters' own ink, not the font's line box: capitals have no descenders.
    const box = context.measureText(text);
    context.fillText(text, opening.x * side, opening.y * side + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  })).arrayBuffer();
}
