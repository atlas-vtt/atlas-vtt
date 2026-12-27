import type { TokenRing } from '../../../atlas/tokenRing';
import { useAtlas } from '../../panel/PanelContext';

/**
 * Atlas's token ring as Atlas answers at this render. Atlas announces no change of its default ring, and asks to be read
 * when its ring is needed; an equal answer is the same object (`ringReader`), so what depends on it stays as it is.
 */
export function useTokenRing(): TokenRing | null {
  return useAtlas()?.tokens?.ring() ?? null;
}
