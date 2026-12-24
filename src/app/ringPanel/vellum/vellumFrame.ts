import type { FramePlacement } from '../../imageProcessing/imageJob';
import { layOutLook } from '../../tokenLooks/lookLayout';
import { PORTRAIT_FOOTPRINT } from '../../tokenLooks/portraitLayout';
import type { ShownLook } from '../../tokenLooks/shownLook';

/**
 * Where a token's vellum lies and where its art lies on it: the background's box (`aspect`, its height by its width) and
 * the art's place in the square around that box's middle, in that square's units, as a vellum job takes them
 * (`renderVellum`). Laid out as every drawer lays the token out (`layOutLook`), so the shadows fall where the art is.
 */
export interface VellumFrame {
  readonly placement: FramePlacement;
  readonly aspect: number;
}

const round = (value: number): number => Math.round(value * 1e5) / 1e5;

/** The vellum frame of a token showing `shown` with art of `art` size; null where it shows no art to lie behind. */
export function vellumFrame(shown: ShownLook, art: { readonly width: number; readonly height: number }): VellumFrame | null {
  const backed: ShownLook = { ...shown, background: { kind: 'colour', colour: '#000000' } };
  const { parts } = layOutLook(backed, PORTRAIT_FOOTPRINT, art);
  const back = parts.find((part) => part.part === 'background')?.box;
  const front = parts.find((part) => part.part === 'art')?.box;
  if (!back || !front || back.width <= 0 || back.height <= 0 || front.width <= 0) return null;
  const side = Math.max(back.width, back.height);
  const left = back.x + back.width / 2 - side / 2;
  const top = back.y + back.height / 2 - side / 2;
  return {
    placement: {
      centerX: round((front.x + front.width / 2 - left) / side),
      centerY: round((front.y + front.height / 2 - top) / side),
      width: round(front.width / side),
    },
    aspect: round(back.height / back.width),
  };
}

/** One key per frame, so tokens whose vellum would be the same picture share it. */
export const frameKey = (frame: VellumFrame): string => `${frame.placement.centerX},${frame.placement.centerY},${frame.placement.width},${frame.aspect}`;

