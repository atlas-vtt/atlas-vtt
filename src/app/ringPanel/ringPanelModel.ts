import type { LookBackground, TokenLook } from '../tokenLooks/lookTypes';

/**
 * What the ring panel shows and changes of one token. `ring` undefined follows the default ring;
 * `colour` is the colour the token shows (a placed token's live colour, else its look's).
 */
export interface PanelValue {
  readonly ring: string | null | undefined;
  readonly colour: string | null;
  readonly background: LookBackground | null | undefined;
  readonly over: boolean;
}

/** One thing the GM touched in the panel; only it changes on every token the panel is open for. */
export type PanelChange =
  | { readonly ring: string | null }
  | { readonly colour: string | null }
  | { readonly background: LookBackground | null }
  | { readonly over: boolean };

/** The panel's part: everything, or only the rings (the default ring of Appearance). */
export type PanelPart = 'all' | 'rings';

/** An entry a plugin adds to the panel, last (`api.tokenEditor.addEntry`). */
export interface RingPanelEntry {
  readonly id: string;
  readonly title: string;
  /** An icon's id, as Obsidian's `setIcon` takes one. */
  readonly icon?: string | undefined;
  open(): void;
}

/** Where the tokens differ. */
export const MIXED = Symbol('mixed');
export type Shared<T> = T | typeof MIXED;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What every value says of `key`, or `MIXED` where they differ (nothing selected reads as mixed). */
export function shared<K extends keyof PanelValue>(values: readonly PanelValue[], key: K): Shared<PanelValue[K]> {
  const [first, ...rest] = values;
  if (!first) return MIXED;
  return rest.every((value) => same(value[key], first[key])) ? first[key] : MIXED;
}

/** The ring a value shows: its own, the default where it follows that (`ring` undefined). */
export const shownRingId = (value: PanelValue, defaultRing: string | null): string | null => (value.ring === undefined ? defaultRing : value.ring);

/** The panel's value of a token from its look and switch, and the live colour that wins over the look's. */
export function panelValueOf(look: TokenLook | undefined, showRing: boolean | undefined, liveColour?: string): PanelValue {
  const ring = look?.ring !== undefined ? look.ring : showRing === false ? null : undefined;
  return {
    ring,
    colour: liveColour ?? look?.colour ?? null,
    background: look?.background,
    over: look?.over !== undefined && look.over !== null,
  };
}

/** No colour, stored where a colour below would show otherwise: white is none (`resolveShownLook`). */
export const NO_COLOUR = '#ffffff';

/**
 * The look with `change` made. "None" is stored where what the look follows (`below`: a placed token's
 * library look) or its ring would bring something; elsewhere a field that comes back to nothing is
 * left out, so a look that holds nothing is undefined.
 */
export function lookWith(look: TokenLook | undefined, change: PanelChange, below?: TokenLook): TokenLook | undefined {
  const next: TokenLook = { ...look };
  if ('ring' in change) next.ring = change.ring;
  if ('colour' in change) {
    if (change.colour !== null) next.colour = change.colour;
    else if (below?.colour !== undefined) next.colour = NO_COLOUR;
    else delete next.colour;
  }
  // A ring may bring a background of its own, which only a stored none keeps away.
  if ('background' in change) next.background = change.background;
  if ('over' in change) {
    if (change.over) next.over = 'top';
    else if (below?.over !== undefined && below.over !== null) next.over = null;
    else delete next.over;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** The ring switch older versions read for a look: on where it names a ring or follows the default, off where it names none. */
export const ringSwitch = (look: TokenLook | undefined, before: boolean | undefined): boolean =>
  (look?.ring !== undefined ? look.ring !== null : before !== false);

/** Whether a ring (its name and tags) answers a search; every word must be found. */
export function ringMatches(query: string, name: string, tags: readonly string[] = []): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [name, ...tags].join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

/** Tags as typed: separated by commas, trimmed, once each. */
export function tagsFromText(text: string): string[] {
  return [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))];
}

/** Backgrounds offered as swatches: a few gradients that sit well behind most art. */
export const BACKGROUND_GRADIENTS: readonly { readonly id: string; readonly colours: [string, string] }[] = [
  { id: 'dusk', colours: ['#6f5a86', '#2b2338'] },
  { id: 'moss', colours: ['#7c8b5a', '#2c3420'] },
  { id: 'ochre', colours: ['#c79a5b', '#54381d'] },
  { id: 'slate', colours: ['#6d8698', '#25313b'] },
];

/** Ring colours offered as swatches, the token menu's Ring Color's own; any other comes from the colour picker. */
export const RING_COLOURS: readonly string[] = ['#e93147', '#ec7500', '#e0ac00', '#08b94e', '#086ddd', '#7852ee'];
