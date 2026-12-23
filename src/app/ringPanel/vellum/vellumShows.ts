import type { SurfaceMasks } from '../../imageProcessing/imageProcessing';
import { clearInOpening } from '../../imageProcessing/openingClear';
import { CLEAR_FOR_AUTO_VELLUM } from '../../tokenLooks/lookVellum';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { vellumFrame } from './vellumFrame';

/** What of a chosen vellum must show: under less, the art covers all of it, a picture nothing would ever see. */
const CLEAR_FOR_CHOSEN = 0.005;

/** Whether a vellum whose art leaves `clear` of its opening shows: one that came by itself needs `CLEAR_FOR_AUTO_VELLUM`, a chosen one anything. */
export const vellumShows = (clear: number, auto: boolean): boolean => clear >= (auto ? CLEAR_FOR_AUTO_VELLUM : CLEAR_FOR_CHOSEN);

/** How a vellum would lie behind the art: come by itself or chosen, and over the art cut out of its paper (only a chosen one on a card). */
export interface VellumAsk {
  readonly auto: boolean;
  readonly cut: boolean;
}

/**
 * Whether this art shows anything behind it inside this ring's opening, where `shown` lays it out: the one question a
 * card, a panel and a save ask (a save's image job counts the same, `renderVellum`). `masks` is the art as read.
 */
export function vellumShowsBehind(masks: SurfaceMasks, shown: ShownLook, ask: VellumAsk): boolean {
  const frame = vellumFrame(shown, masks.size);
  if (!frame) return false;
  const mask = ask.cut ? masks.cut ?? masks.alpha : masks.alpha;
  return vellumShows(clearInOpening(mask, masks.size, frame.placement, frame.aspect), ask.auto);
}
