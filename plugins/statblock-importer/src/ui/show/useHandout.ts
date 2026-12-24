import { useSyncExternalStore } from 'react';
import type { AtlasHandout } from '../../atlas/atlasPlayerView';
import { useAtlas } from '../panel/PanelContext';

const NEVER = (): (() => void) => () => undefined;

/** The handout Atlas shows the players now, from anywhere in Atlas, followed as it changes; `null` where none is shown or Atlas does not tell. */
export function useHandoutShown(): AtlasHandout | null {
  const handout = useAtlas()?.playerView?.handout ?? null;
  const shown = useSyncExternalStore(handout?.subscribe ?? NEVER, () => handout?.shown() ?? false);
  return shown ? handout : null;
}
