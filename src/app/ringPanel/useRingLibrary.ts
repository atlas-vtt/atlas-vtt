import { useCallback, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { useAtlasSettings } from '../keyboard/useMapHotkeys';
import { RingLibrary, type LibraryRing } from '../services/rings/RingLibrary';
import { SettingsService } from '../services/SettingsService';
import { IRON_RING_ID } from '../tokenLooks/builtInRings';

/** Every ring a token can wear, followed as the library changes. */
export function useRingLibrary(app: App): readonly LibraryRing[] {
  const library = RingLibrary.forApp(app);
  const subscribe = useCallback((listener: () => void) => library.onChange(listener), [library]);
  return useSyncExternalStore(subscribe, () => library.list());
}

/** The default ring (a ring's id, or null for none) and what sets it. */
export function useDefaultRing(app: App): { id: string | null; set: (id: string | null) => void } {
  const settings = useAtlasSettings(SettingsService.forApp(app));
  return {
    id: settings ? settings.get('tokenRing') : IRON_RING_ID,
    set: (id) => settings?.set('tokenRing', id),
  };
}
