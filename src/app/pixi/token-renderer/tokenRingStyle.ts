import ironRingUrl from '../../assets/token-ring.webp';
import woodRingUrl from '../../assets/token-ring-wood.avif';

/** What the tokens' rings are made of. The ids are stored in the settings. */
export type TokenRingStyle = 'iron' | 'wood';

export const DEFAULT_TOKEN_RING_STYLE: TokenRingStyle = 'iron';

/** The picture of each ring. All have the opening of `TOKEN_RING_OPENING`. */
export const TOKEN_RING_PICTURES: Readonly<Record<TokenRingStyle, string>> = { iron: ironRingUrl, wood: woodRingUrl };

/** The tint of a ring without a colour: its picture as it is. */
export const UNTINTED_RING = 0xffffff;

export function isTokenRingStyle(value: unknown): value is TokenRingStyle {
  return value === 'iron' || value === 'wood';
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
