import { labOfRgb, rgbOfLab, type Rgb } from './oklab';

/**
 * Keeps pale art from vanishing into vellum of its own hue (a pink creature on
 * pink vellum): the vellum's lightness moves until it stands far enough from
 * the art's, and its hue never changes. Pure.
 */

/**
 * The least OKLab lightness between the subject's mean and the vellum: its
 * tone at the rim, the darkest it gets and where the art's limbs and tails
 * reach, stands at least this much lighter than the subject. Where the vellum
 * cannot get that light, deeper vellum whose lightest tone stands this much
 * darker than the subject is taken instead (a white ghost), if it can get that
 * deep; otherwise the vellum gets as light as it may.
 */
export const MIN_VELLUM_CONTRAST = 0.25;
/** The vellum's lightest tone is lifted to at most this lightness: beyond it the vellum reads as white. */
const LIGHTEST_VELLUM = 0.975;
/** And deepened to at least this one: the approved look has no dark backdrops. */
const DEEPEST_VELLUM = 0.7;
/** A lifted rim keeps at least this share of its fall from the light behind the head. */
const KEPT_FALL = 0.6;

export interface VellumColours {
  /** Behind the head. */
  inner: Rgb;
  /** At the rim. */
  outer: Rgb;
}

export interface VellumLightness {
  inner: number;
  outer: number;
}

/** The vellum's lightness behind the head (`inner`) and at the rim (`outer`) for a subject of mean lightness `subject`. */
export function contrastLightness(inner: number, outer: number, subject: number): VellumLightness {
  const rimTarget = subject + MIN_VELLUM_CONTRAST;
  if (rimTarget <= outer) return { inner, outer };
  const lifted = Math.max(inner, Math.min(LIGHTEST_VELLUM, inner + (rimTarget - outer)));
  const highestRim = lifted - KEPT_FALL * (inner - outer);
  if (rimTarget <= highestRim) return { inner: lifted, outer: rimTarget };
  const deepened = subject - MIN_VELLUM_CONTRAST;
  if (deepened >= DEEPEST_VELLUM && deepened < inner) return { inner: deepened, outer: outer - (inner - deepened) };
  return { inner: lifted, outer: Math.max(outer, highestRim) };
}

/** `colours` with their lightness moved for a subject of mean lightness `subject` (null leaves them); their hue and chroma stay. */
export function withContrast(colours: VellumColours, subject: number | null): VellumColours {
  if (subject === null) return colours;
  const inner = labOfRgb(colours.inner);
  const outer = labOfRgb(colours.outer);
  const lightness = contrastLightness(inner[0], outer[0], subject);
  if (lightness.inner === inner[0] && lightness.outer === outer[0]) return colours;
  return {
    inner: rgbOfLab([lightness.inner, inner[1], inner[2]]),
    outer: rgbOfLab([lightness.outer, outer[1], outer[2]]),
  };
}
