import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { useAtlasSettings } from '../keyboard/useMapHotkeys';
import { RingLibrary, type LibraryRing } from '../services/rings/RingLibrary';
import { SettingsService } from '../services/SettingsService';
import { IRON_RING_ID, shownBuiltInRing } from '../tokenLooks/builtInRings';
import type { LookHolder } from '../tokenLooks/lookTypes';
import { resolveShownLook, type RingOf } from '../tokenLooks/resolveLook';
import type { ShownRing } from '../tokenLooks/shownLook';

/** What decides the ring of a token in the making: the default ring (null for none), and the rings there are. */
export interface RingDefaults {
  readonly defaultRing: string | null;
  readonly ringOf: RingOf;
}

const BUILT_IN: RingDefaults = { defaultRing: IRON_RING_ID, ringOf: shownBuiltInRing };

/** The vault's ring defaults as they are now; without a vault, iron and the built-in rings. */
export function ringDefaultsOf(app: App | null | undefined): RingDefaults {
  if (!app) return BUILT_IN;
  const settings = SettingsService.forApp(app);
  const rings = RingLibrary.forApp(app);
  return { defaultRing: settings ? settings.get('tokenRing') : IRON_RING_ID, ringOf: (id) => rings.get(id)?.shown ?? null };
}

/**
 * Whether a card of the creator shows a ring: the one it chose, else the default ring, as its token will show it.
 * The card's frame, its crop, the art's place in the ring and the switch a new token is saved with all follow it.
 */
export function cardFramed(card: LookHolder, defaults: RingDefaults): boolean {
  return cardRing(card, defaults) !== null;
}

/** The ring a card shows; null for none. */
export const cardRing = (card: LookHolder, defaults: RingDefaults): ShownRing | null =>
  resolveShownLook(card, null, defaults.defaultRing, defaults.ringOf).ring;

const NO_RINGS: readonly LibraryRing[] = [];
const unsubscribed = (): (() => void) => () => undefined;

/** `ringDefaultsOf`, followed as the default ring and the rings change. */
export function useRingDefaults(app: App | null): RingDefaults {
  const settings = useAtlasSettings(SettingsService.forApp(app ?? undefined));
  const library = app ? RingLibrary.forApp(app) : null;
  const subscribe = useCallback((listener: () => void) => library?.onChange(listener) ?? (() => undefined), [library]);
  const rings = useSyncExternalStore(library ? subscribe : unsubscribed, () => library?.list() ?? NO_RINGS);
  const defaultRing = app && settings ? settings.get('tokenRing') : IRON_RING_ID;
  // `rings` stands for the library's state: a new list means a ring came, changed or went.
  return useMemo(() => (library ? { defaultRing, ringOf: (id: string) => library.get(id)?.shown ?? null } : BUILT_IN), [library, defaultRing, rings]);
}
