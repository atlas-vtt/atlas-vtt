import { isHexColor } from '../utils/hexColor';
import type { LookBackground, Vellum } from './lookTypes';
import type { ShownRing } from './shownLook';

/**
 * What a look names in place of a vellum picture not made yet: a token in the making (a creator's card) gets
 * its vellum made at its save, from its art as it is then. Names no file, so nothing draws it.
 */
export const VELLUM_TO_MAKE = 'atlas:vellum';

/** The vellum `background` is, or null for none: a `vellum` this version cannot read is a picture like any other. */
export function vellumOf(background: LookBackground | null | undefined): Vellum | null {
  if (!background || !('picture' in background)) return null;
  const { vellum } = background;
  return vellum === true || isHexColor(vellum) ? vellum : null;
}

/** A background of vellum whose picture is still to be made; `auto` where it comes by itself with a ring. */
export const vellumToMake = (vellum: Vellum, auto = false): LookBackground => ({ picture: VELLUM_TO_MAKE, vellum, ...(auto && { auto: true as const }) });

/** Whether `background` is vellum that came by itself with a ring, which goes with the ring. */
export const isAutoVellum = (background: LookBackground | null | undefined): boolean =>
  vellumOf(background) === true && background !== null && background !== undefined && 'auto' in background && background.auto === true;

/**
 * The share of the background's inner disc the art must leave clear, as it lies, for vellum to come by itself: art with
 * a few soft edge pixels, or see-through only in corners a ring hides, has a background of its own.
 */
export const CLEAR_FOR_AUTO_VELLUM = 0.05;

/** Whether `background` is vellum whose picture is still to be made. */
export const vellumWaits = (background: LookBackground | null | undefined): boolean =>
  vellumOf(background) !== null && background !== null && background !== undefined && 'picture' in background && background.picture === VELLUM_TO_MAKE;

/**
 * Vellum in four fixed hues, beside the art's own: quiet and warm, none dark. Only their hue counts (`vellumHue`) and
 * their saturation, how far the vellum leans toward it (`vellumTint`); the vellum keeps its own lightness and softness.
 */
export const VELLUM_HUES: readonly { readonly id: 'plum' | 'sage' | 'ochre' | 'slate'; readonly colour: string }[] = [
  { id: 'plum', colour: '#8c7a9e' },
  { id: 'sage', colour: '#93a07c' },
  { id: 'ochre', colour: '#c4a064' },
  { id: 'slate', colour: '#8696a6' },
];

/** Whether a vellum's colour is one of the four hues; any other is a colour the GM picked, which the vellum then has, dark or light. */
export const isVellumHue = (colour: string): boolean => VELLUM_HUES.some((hue) => hue.colour === colour.toLowerCase());

/** Below this chroma (HSV saturation times value) a colour has no hue worth following: its vellum keeps its own warm tone. */
const GREY = 0.06;

/** The hue in [0, 1) the vellum of `colour` (`#rrggbb`) is tinted toward; null for a grey, whose vellum is untinted. */
export function vellumHue(colour: string): number | null {
  const value = Number.parseInt(colour.slice(1), 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma < GREY) return null;
  const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  return hue / 6;
}

/** A colour's saturation from which its vellum moves as far toward its hue as the art's own does. */
const FULL_TINT_SATURATION = 0.3;
/** The least share of that a colour's vellum keeps, so even a greyish one shows its hue. */
const LEAST_TINT = 0.35;

/**
 * How far toward its hue the vellum of `colour` moves, as a share of how far the art's own does: a quiet colour gives
 * quiet vellum, nearer the vellum's own warm tone. For the four hues; a picked colour is the vellum's own.
 */
export function vellumTint(colour: string): number {
  const value = Number.parseInt(colour.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const max = Math.max(...channels);
  const saturation = max === 0 ? 0 : (max - Math.min(...channels)) / max;
  return Math.min(1, Math.max(LEAST_TINT, saturation / FULL_TINT_SATURATION));
}

/** What a vellum's `colour` asks of its painting: a hue to lean toward and how far, or a colour (channels in [0, 1]) to have. */
export type VellumDye = { readonly hue: number | null; readonly tint: number } | { readonly rgb: readonly [number, number, number] };

export function vellumDye(colour: string): VellumDye {
  if (isVellumHue(colour)) return { hue: vellumHue(colour), tint: vellumTint(colour) };
  const value = Number.parseInt(colour.slice(1), 16);
  return { rgb: [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255] };
}

/** Whether vellum that comes by itself goes with `ring`: with any that brings no background of its own, and never without one. */
export const takesAutoVellum = (ring: Pick<ShownRing, 'background'> | null): boolean => ring !== null && ring.background === null;
