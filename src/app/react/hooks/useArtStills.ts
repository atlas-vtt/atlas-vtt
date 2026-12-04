import { useCallback, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { artStillsTaken, onArtStill } from '../../services/artStills';

/**
 * A number that changes whenever the first frame of a token video was taken (`artSrc`): what
 * shows art as an image puts it among the dependencies of its address, which is null until then.
 * Without an app, nothing is taken.
 */
export function useArtStills(app: App | null | undefined): number {
  const subscribe = useCallback((changed: () => void) => (app ? onArtStill(app, changed) : () => undefined), [app]);
  return useSyncExternalStore(subscribe, () => (app ? artStillsTaken(app) : 0));
}
