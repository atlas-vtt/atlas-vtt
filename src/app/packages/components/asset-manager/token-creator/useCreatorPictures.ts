import { useEffect, useRef } from 'react';
import { keepHeld, releaseHeld } from '../../../../ringPanel/heldPictures';
import { picturesOfLooks } from '../../../../tokenLooks/lookPictures';
import type { CreatorMode } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';

/** Keeps the pictures the looks of an open creator's cards hold (`holdPicture`) in memory while a card or the creator's draft names them. */
export function useCreatorPictures(mode: CreatorMode, previews: TokenPreviewsApi): void {
  const latest = useRef(previews);
  latest.current = previews;
  useEffect(() => {
    const stopHolding = keepHeld(() => picturesOfLooks(latest.current.current()));
    return () => {
      stopHolding();
      // After the previews' own cleanup has kept the draft, which holds its cards' pictures on.
      window.setTimeout(releaseHeld, 0);
    };
  }, [mode]);
}
