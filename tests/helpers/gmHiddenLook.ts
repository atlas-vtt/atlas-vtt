import { GM_HIDDEN_LOOK } from '../../src/app/fog/gmHiddenLook';

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** The GM's look of hidden ground as `GM_HIDDEN_GLSL` computes it, for 0..255 channels. */
export function gmHidden(rgb: readonly number[], strength: number): number[] {
  const c = rgb.map((v) => v / 255);
  const grey = c.reduce((sum, v, i) => sum + v * LUMA[i]!, 0);
  return c.map((v, i) => Math.round(255 * ((v + (grey - v) * GM_HIDDEN_LOOK.grey) * (1 - strength * GM_HIDDEN_LOOK.darken) + GM_HIDDEN_LOOK.tint[i]! * strength)));
}

/** How far two colours lie apart at most, in any channel. */
export function channelsApart(a: readonly number[], b: readonly number[]): number {
  return Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
}
