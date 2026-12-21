import { useEffect } from 'react';
import type { ScanKeys } from '../read/scanKeys';
import { useHandoutShown } from './useHandout';

interface HandoutKeyOptions {
  /** Whether this view may toggle the handout tool on or off right now. */
  readonly canToggle: boolean;
  readonly onToggle: () => void;
  /** True while an import holds the book inert. */
  readonly disabled?: boolean;
}

/**
 * Binds the `H` key for the handout tool: while a handout is shown to players, `H` dismisses it and leaves the tool as
 * it is (matching the button); otherwise it toggles "Create handout" on or off (leaving Zen mode when turned on, just as
 * the button does).
 */
export function useHandoutKey(keys: ScanKeys, { canToggle, onToggle, disabled = false }: HandoutKeyOptions): void {
  const handout = useHandoutShown();
  useEffect(() => keys.useHandout(() => {
    if (disabled) return false;
    if (handout) {
      handout.takeBack();
      return true;
    }
    if (!canToggle) return false;
    onToggle();
    return true;
  }), [keys, handout, canToggle, onToggle, disabled]);
}
