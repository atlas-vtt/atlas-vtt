/** The tint of a ring without a colour: its picture as it is. */
export const UNTINTED_RING = 0xffffff;

/** The tint a ring of `colour` (`#rrggbb`) is drawn with; none for a token without a colour. */
export function tokenRingTint(colour: string | null | undefined): number {
  const tint = Number.parseInt((colour ?? '').replace('#', ''), 16);
  return Number.isFinite(tint) ? tint : UNTINTED_RING;
}
