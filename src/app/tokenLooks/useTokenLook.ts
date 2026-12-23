import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { lookSource, type LookSubject } from './lookSource';
import type { PortraitLook } from './portraitLayout';
import { onTokenLookChange, portraitPictureUrl } from './portraitLook';

/**
 * The look `token` shows, for a `TokenPortrait`, followed as it changes (`lookSource`): a placed token by its id and
 * its own changes, a library token or a statblock's art by its picture. Its DOM twin is `followTokenLook`.
 */
export function useTokenLook(token: LookSubject): PortraitLook {
  const { id, assetId, imagePath, look, showRing, ringColor } = token;
  // One object while the token's own fields stay: the source answers from what it worked out for it.
  const subject = useMemo((): LookSubject => ({ id, assetId, imagePath, look, showRing, ringColor }), [id, assetId, imagePath, look, showRing, ringColor]);
  const subscribe = useCallback((changed: () => void) => onTokenLookChange(subject, changed), [subject]);
  const shown = useSyncExternalStore(subscribe, () => lookSource.shownLook(subject));
  return useMemo(() => ({ shown, pictureUrl: portraitPictureUrl }), [shown]);
}
