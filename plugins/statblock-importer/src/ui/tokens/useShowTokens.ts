import { useAtlas } from '../panel/PanelContext';
import { useExtractionState } from '../scan/useExtraction';

/** The way to the tokens the last import made in Atlas's library, its asset manager's Tokens tab; `null` where there is none. */
export function useShowTokens(): (() => void) | null {
  const manager = useAtlas()?.assetManager ?? null;
  const made = useExtractionState((state) => (state.summary?.library?.tokens ?? 0) > 0);
  return manager && made ? manager.openTokens : null;
}
