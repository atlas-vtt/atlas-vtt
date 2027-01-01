import type { App } from 'obsidian';
import { AssetService, type TokenAsset } from '../services/AssetService';
import type { LookBackground, TokenLook } from '../tokenLooks/lookTypes';
import { lookLibraryOf } from '../tokenLooks/resolveLook';
import type { ShownBackground, ShownLook } from '../tokenLooks/shownLook';
import type { TokenUpdates } from '../types/viewState';
import { lookWith, ringSwitch, type PanelChange, type PanelValue } from './ringPanelModel';
import { isAutoVellum, takesAutoVellum, vellumOf } from '../tokenLooks/lookVellum';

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
export function placedPanelValue(shown: ShownLook, stored?: LookBackground | null): PanelValue {
  // A vellum tells the panel what was chosen, which what it shows no longer says; one that came by itself shows only with a ring that takes it.
  const background = vellumOf(stored) !== null && shown.background !== null && (!isAutoVellum(stored) || takesAutoVellum(shown.ring)) ? stored : storedBackground(shown.background);
  return { ring: shown.ring?.id ?? null, colour: shown.colour, background, over: shown.over !== null, depth: shown.depth };
}

/** What a placed token's own look, over its library token's (`library`), says of its background; undefined for nothing chosen. */
export const placedBackground = (token: PlacedLook, library?: TokenLook): LookBackground | null | undefined =>
  (token.look?.background !== undefined ? token.look.background : library?.background);

/** The library token whose look a placed token follows (`lookLibraryOf`), as the index holds it now. */
export function placedLibraryToken(app: App, token: { readonly assetId?: string | undefined; readonly imagePath: string }): TokenAsset | null {
  const library = AssetService.getInstance(app).loadedTokenAssets();
  return lookLibraryOf(token, (id) => library.find((asset) => asset.id === id), (art) => library.find((asset) => asset.imagePath === art));
}

/**
 * A placed token changed by the panel: the colour is its live colour (Ring Color, which wins over every
 * look's), the rest goes into its own look, and the switch older versions read stays true to it. What
 * is taken off where its library token's look (`library`) sets it is stored as none, so it stays off.
 */
export function placedChange(token: PlacedLook, change: PanelChange, library?: TokenLook): TokenUpdates {
  if ('colour' in change) {
    // A colour of its own replaces a none stored before; none hides the library token's colour.
    const look = lookWith(token.look, { colour: null }, change.colour === null ? library : undefined);
    return { ringColor: change.colour ?? undefined, ...(look !== token.look && { look }) };
  }
  const look = lookWith(token.look, change, library);
  return { look, ...('ring' in change && { showRing: ringSwitch(look, token.showRing) }) };
}

/** `token` with `updates` laid over it, as the store will hold it. */
export const withUpdates = <T extends PlacedLook>(token: T, updates: TokenUpdates): T => ({ ...token, ...updates });
