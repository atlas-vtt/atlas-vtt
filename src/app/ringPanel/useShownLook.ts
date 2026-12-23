import { useMemo } from 'react';
import type { App } from 'obsidian';
import { RingLibrary } from '../services/rings/RingLibrary';
import { resolveShownLook, type LookedToken } from '../tokenLooks/resolveLook';
import type { LookHolder } from '../tokenLooks/lookTypes';
import type { ShownLook } from '../tokenLooks/shownLook';
import { useDefaultRing, useRingLibrary } from './useRingLibrary';

/** What a token in the making shows: its own look over `library` (a placed token's) over the default ring, followed as rings and the default change. */
export function useShownLook(app: App, token: LookedToken, library: LookHolder | null = null): ShownLook {
  const rings = useRingLibrary(app);
  const defaultRing = useDefaultRing(app).id;
  return useMemo(() => {
    const library_ = RingLibrary.forApp(app);
    return resolveShownLook(token, library, defaultRing, (id) => library_.get(id)?.shown ?? null);
    // `rings` stands for the library's state: a new list means a ring came, changed or went.
  }, [app, token.look, token.showRing, token.ringColor, library, defaultRing, rings]);
}
