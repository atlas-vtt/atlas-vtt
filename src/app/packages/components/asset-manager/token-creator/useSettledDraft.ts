import { useCallback, useEffect, useState } from 'react';
import type { App } from 'obsidian';
import type { AssetService } from '../../../../services/AssetService';
import { forgetUnsettledPreviews, hasUnsettledPreviews, runningCreatorSave, settleCreatorDraft, type DraftOwner } from './creatorDraft';
import { standingsOf } from './draftStanding';
import type { CreatorMode } from './types';

/**
 * Where the draft a creator holds stands: a closed creator's save may still store some of it (`waiting`), the
 * library is asked about previews a save could not tell it registered (`checking`), some of those it could not
 * tell either (`unknown`, until a creator opening asks again), or none is left in doubt (`settled`).
 */
export type DraftPhase = 'waiting' | 'checking' | 'unknown' | 'settled';

export interface DraftLibrary {
  app: App | null;
  assetService: AssetService | null;
  /** The asset service could not start, so the library cannot be asked. */
  failed: boolean;
}

export interface SettledDraft {
  phase: DraftPhase;
  /** Asks the library where the previews a save of this creator left in doubt stand; returns how many it stored. */
  settle: () => Promise<number>;
  /** Previews the GM removed: they hold saving back no more. */
  forget: (ids: readonly string[]) => void;
}

function phaseAfterSave(owner: DraftOwner): DraftPhase {
  return hasUnsettledPreviews(owner) ? 'checking' : 'settled';
}

/**
 * Settles the draft a creating creator opens with against the saves of the creators of its kind before it, and
 * the previews its own saves leave in doubt, kept as `owner`'s. `removeSaved` takes out the previews the library stored.
 */
export function useSettledDraft(mode: CreatorMode, creating: boolean, { app, assetService, failed }: DraftLibrary, removeSaved: (ids: readonly string[]) => void, owner: DraftOwner = mode): SettledDraft {
  const [earlierSave] = useState(() => (creating ? runningCreatorSave(mode) : undefined));
  const [phase, setPhase] = useState<DraftPhase>(() => (!creating ? 'settled' : earlierSave ? 'waiting' : phaseAfterSave(owner)));

  const ask = useCallback(async (): Promise<{ next: DraftPhase; stored: number }> => {
    const stored = await settleCreatorDraft(owner, (waiting) => standingsOf(app, assetService, waiting), removeSaved);
    return { next: hasUnsettledPreviews(owner) ? 'unknown' : 'settled', stored };
  }, [owner, app, assetService, removeSaved]);

  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    let mounted = true;
    void earlierSave?.then(() => { if (mounted) setPhase(phaseAfterSave(owner)); });
    return () => { mounted = false; };
  }, [phase, earlierSave, owner]);

  useEffect(() => {
    if (phase !== 'checking' || (!assetService && !failed)) return undefined;
    let mounted = true;
    void ask().then(({ next }) => { if (mounted) setPhase(next); });
    return () => { mounted = false; };
  }, [phase, assetService, failed, ask]);

  const settle = useCallback(async (): Promise<number> => {
    const { next, stored } = await ask();
    setPhase(next);
    return stored;
  }, [ask]);
  const forget = useCallback((ids: readonly string[]): void => {
    forgetUnsettledPreviews(owner, ids);
    if (!hasUnsettledPreviews(owner)) setPhase(current => (current === 'unknown' ? 'settled' : current));
  }, [owner]);
  return { phase, settle, forget };
}
