import { lookSource, type LookSubject } from '../../../tokenLooks/lookSource';
import type { PortraitFit } from '../../../tokenLooks/portraitLayout';
import { onTokenLookChange, portraitLookOf } from '../../../tokenLooks/portraitLook';
import { createTokenPortrait, dressTokenPortrait } from './tokenPortraitElement';

interface FollowedPortraitOptions {
  src: string;
  alt: string;
  fit?: PortraitFit | undefined;
  cls?: string | undefined;
}

/**
 * A portrait built with the DOM (`createTokenPortrait`) wearing the look `token` shows (`lookSource`), dressed again
 * whenever it changes until `stop`. Its React twin is `useTokenLook`.
 */
export function createFollowedTokenPortrait(parent: HTMLElement, token: LookSubject, options: FollowedPortraitOptions): { portrait: HTMLElement; stop: () => void } {
  let look = portraitLookOf(token);
  const portrait = createTokenPortrait(parent, { ...options, look });
  const stop = onTokenLookChange(token, () => {
    const shown = lookSource.shownLook(token);
    if (shown === look.shown) return;
    look = { ...look, shown };
    dressTokenPortrait(portrait, look, options.src, options.fit);
  });
  return { portrait, stop };
}
