import { TokenLookResolver } from '../../src/app/services/tokenLooks/TokenLookResolver';
import { shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { installLookSource } from '../../src/app/tokenLooks/lookSource';

/**
 * Makes the built-in ring `id` (null: none) the default ring every drawer asks for, over an empty
 * library, as the GM choosing it in the settings does. Returns what puts the one before back.
 */
export function wearDefaultRing(id: string | null): () => void {
  const none = (): (() => void) => () => undefined;
  return installLookSource(new TokenLookResolver({
    libraryTokens: () => [],
    onLibraryChange: none,
    ring: shownBuiltInRing,
    onRingsChange: none,
    defaultRing: () => id,
    onDefaultRingChange: none,
    vaultUrl: () => null,
  }));
}
