import { useCallback, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { useAtlasSettings } from '../keyboard/useMapHotkeys';
import { RingLibrary, type LibraryRing } from '../services/rings/RingLibrary';
import { SettingsService } from '../services/SettingsService';
import { IRON_RING_ID } from '../tokenLooks/builtInRings';
import { withRecentRing } from './recentRings';

/** Every ring a token can wear, followed as the library changes. */
export function useRingLibrary(app: App): readonly LibraryRing[] {
  const library = RingLibrary.forApp(app);
  const subscribe = useCallback((listener: () => void) => library.onChange(listener), [library]);
  return useSyncExternalStore(subscribe, () => library.list());
}

interface DefaultRing {
  /** A ring's id, or null for none. */
  readonly id: string | null;
  /** The default rings chosen last, the last of them first; null where that was none. */
  readonly recent: readonly (string | null)[];
  readonly set: (id: string | null) => void;
}

const NONE_CHOSEN: readonly (string | null)[] = [];

/** The default ring, those chosen before it, and what sets it. */
export function useDefaultRing(app: App): DefaultRing {
  const settings = useAtlasSettings(SettingsService.forApp(app));
  return {
    id: settings ? settings.get('tokenRing') : IRON_RING_ID,
    recent: settings ? settings.get('recentRings') : NONE_CHOSEN,
    set: (id) => {
      if (!settings || id === settings.get('tokenRing')) return;
      settings.set('recentRings', withRecentRing(settings.get('recentRings'), id, settings.get('tokenRing')));
      settings.set('tokenRing', id);
    },
  };
}
