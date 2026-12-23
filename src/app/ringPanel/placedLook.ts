import type { LookBackground, TokenLook } from '../tokenLooks/lookTypes';
import type { ShownBackground, ShownLook } from '../tokenLooks/shownLook';
import type { TokenUpdates } from '../types/viewState';
import { lookWith, ringSwitch, type PanelChange, type PanelValue } from './ringPanelModel';

/** A placed token's own changes: its look, its live colour (Ring Color) and the switch older versions read. */
export interface PlacedLook {
  readonly look?: TokenLook | undefined;
  readonly ringColor?: string | undefined;
  readonly showRing?: boolean | undefined;
}

function storedBackground(background: ShownBackground | null): LookBackground | null {
  if (!background) return null;
  if (background.kind === 'colour') return { colour: background.colour };
  if (background.kind === 'gradient') return { gradient: [...background.colours] };
  return background.picture.kind === 'vault' ? { picture: background.picture.path } : null;
}

/**
 * What the panel shows of a placed token: what it shows, its own changes over its library token's look
 * (`shown`), so a tile is marked for the ring it wears however it came by it.
 */
export function placedPanelValue(shown: ShownLook): PanelValue {
  return { ring: shown.ring?.id ?? null, colour: shown.colour, background: storedBackground(shown.background), over: shown.over !== null };
}

/**
 * A placed token changed by the panel: the colour is its live colour (Ring Color, which wins over every
 * look's), the rest goes into its own look, and the switch older versions read stays true to it.
 */
export function placedChange(token: PlacedLook, change: PanelChange): TokenUpdates {
  if ('colour' in change) return { ringColor: change.colour ?? undefined };
  const look = lookWith(token.look, change);
  return { look, ...('ring' in change && { showRing: ringSwitch(look, token.showRing) }) };
}

/** `token` with `updates` laid over it, as the store will hold it. */
export const withUpdates = <T extends PlacedLook>(token: T, updates: TokenUpdates): T => ({ ...token, ...updates });
