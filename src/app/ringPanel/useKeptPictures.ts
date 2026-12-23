import { useEffect, useRef } from 'react';
import { lookPictures } from '../tokenLooks/lookPictures';
import { keepHeld, releaseHeld } from './heldPictures';

/**
 * Holds the pictures `look` names while the component that shows it is mounted (a dialog whose ring panel chose
 * them from the computer), and lets go of every held picture nobody keeps when it goes.
 */
export function useKeptPictures(look: unknown): void {
  const latest = useRef(look);
  latest.current = look;
  useEffect(() => {
    const stopHolding = keepHeld(() => lookPictures(latest.current));
    return () => {
      stopHolding();
      releaseHeld();
    };
  }, []);
}
