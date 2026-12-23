import ironRingUrl from '../../assets/token-ring.webp';
import oakRingUrl from '../../assets/token-ring-oak.avif';
import slimWoodRingUrl from '../../assets/token-ring-wood-slim.avif';
import woodRingUrl from '../../assets/token-ring-wood.avif';

/** What the tokens' rings are made of. The ids are stored in the settings. */
export type TokenRingStyle = 'iron' | 'wood' | 'wood-slim' | 'oak';

export const DEFAULT_TOKEN_RING_STYLE: TokenRingStyle = 'iron';

/**
 * Where a framed token's art shows through its ring: a circle in fractions of the ring's outer radius, `y` from the
 * ring's centre (negative above it, where a band is drawn thicker below).
 */
export interface TokenRingOpening {
  readonly y: number;
  readonly radius: number;
}

interface TokenRingLook {
  readonly picture: string;
  /** Measured from the picture by `tokenRingOpening.gpu.test.ts`. */
  readonly opening: TokenRingOpening;
  /** Its picture has a colour of its own, which a token's colour takes the place of. */
  readonly wooden: boolean;
}

export const TOKEN_RINGS: Readonly<Record<TokenRingStyle, TokenRingLook>> = {
  iron: { picture: ironRingUrl, opening: { y: -0.048, radius: 0.715 }, wooden: false },
  wood: { picture: woodRingUrl, opening: { y: -0.048, radius: 0.715 }, wooden: true },
  'wood-slim': { picture: slimWoodRingUrl, opening: { y: -0.026, radius: 0.825 }, wooden: true },
  oak: { picture: oakRingUrl, opening: { y: 0, radius: 0.795 }, wooden: true },
};

/** The tint of a ring without a colour: its picture as it is. */
export const UNTINTED_RING = 0xffffff;

export function isTokenRingStyle(value: unknown): value is TokenRingStyle {
  return typeof value === 'string' && Object.hasOwn(TOKEN_RINGS, value);
}

let style: TokenRingStyle = DEFAULT_TOKEN_RING_STYLE;
const listeners = new Set<() => void>();

/** The ring Atlas draws around framed tokens, on every map and in every portrait. */
export function tokenRingStyle(): TokenRingStyle {
  return style;
}

export function setTokenRingStyle(next: TokenRingStyle): void {
  if (next === style) return;
  style = next;
  for (const listener of Array.from(listeners)) listener();
}

/** Calls `listener` whenever the tokens' rings turn into another kind; returns what stops it. */
export function onTokenRingStyleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The tint a ring of `colour` (`#rrggbb`) is drawn with; none for a token without a colour. */
export function tokenRingTint(colour: string | null | undefined): number {
  const tint = Number.parseInt((colour ?? '').replace('#', ''), 16);
  return Number.isFinite(tint) ? tint : UNTINTED_RING;
}
