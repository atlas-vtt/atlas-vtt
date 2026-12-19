import { useEffect } from 'react';
import type { ScanKeys } from './scanKeys';

/** While `open`, a dialog over the book holds its keys: the arrow keys and Space are the dialog's, wherever the focus is. */
export function useHoldKeys(keys: ScanKeys, open: boolean): void {
  useEffect(() => (open ? keys.hold() : undefined), [keys, open]);
}
