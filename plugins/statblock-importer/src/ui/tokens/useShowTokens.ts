import { useMemo } from 'react';
import { useAtlas } from '../panel/PanelContext';
import { useExtractionState } from '../scan/useExtraction';

/**
 * The way to the tokens the last import made or changed in Atlas's library: its asset manager's Tokens tab, with them
 * selected and in view; `null` where there is none.
 */
export function useShowTokens(): (() => void) | null {
  const manager = useAtlas()?.assetManager ?? null;
  const made = useExtractionState((state) => (state.summary?.library?.tokens ?? 0) > 0);
  const last = useExtractionState((state) => state.lastImport);
  const ids = useMemo(() => (last ? [...new Set([...last.made, ...last.changed.keys()])] : []), [last]);
  return useMemo(() => (manager && made ? () => manager.openTokens(ids) : null), [manager, made, ids]);
}
