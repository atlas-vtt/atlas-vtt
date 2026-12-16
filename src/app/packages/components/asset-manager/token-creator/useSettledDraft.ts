import { useEffect, useState } from 'react';
import type { Asset, AssetService } from '../../../../services/AssetService';
import { hasUnsettledPreviews, runningCreatorSave, settleCreatorDraft } from './creatorDraft';
import type { CreatorMode } from './types';

/**
 * Where the draft a creator opened with stands: a closed creator's save may still store some of it
 * (`waiting`), a save that could not tell whether it registered some of it left those for the library
 * to tell (`checking`), or the library could not be read for that (`unknown`).
 */
type DraftPhase = 'waiting' | 'checking' | 'unknown' | 'settled';

export interface SettledDraft {
  /** Which previews of the draft are still to be saved is not known yet. */
  settling: boolean;
  /** Saving now could register previews of the draft twice. */
  blocked: boolean;
}

function artOf(assets: readonly Asset[]): ReadonlySet<string> {
  return new Set(assets.flatMap(asset => (asset.type === 'token' ? [asset.imagePath] : asset.type === 'map' ? [asset.mapFilePath] : [])));
}

function phaseAfterSave(mode: CreatorMode): DraftPhase {
  return hasUnsettledPreviews(mode) ? 'checking' : 'settled';
}

/** Settles the draft a creating creator opens with, against the saves of the creators of its kind before it. */
export function useSettledDraft(mode: CreatorMode, creating: boolean, assetService: AssetService | null): SettledDraft {
  const [earlierSave] = useState(() => (creating ? runningCreatorSave(mode) : undefined));
  const [phase, setPhase] = useState<DraftPhase>(() => (!creating ? 'settled' : earlierSave ? 'waiting' : phaseAfterSave(mode)));

  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    let mounted = true;
    void earlierSave?.then(() => { if (mounted) setPhase(phaseAfterSave(mode)); });
    return () => { mounted = false; };
  }, [phase, earlierSave, mode]);

  useEffect(() => {
    if (phase !== 'checking' || !assetService) return undefined;
    let mounted = true;
    settleCreatorDraft(mode, async () => artOf(await assetService.getAssets())).then(
      () => { if (mounted) setPhase('settled'); },
      (error: unknown) => {
        console.error('[TokenCreator] Could not read the library to settle the draft:', error);
        if (mounted) setPhase('unknown');
      },
    );
    return () => { mounted = false; };
  }, [phase, assetService, mode]);

  return { settling: phase === 'waiting' || phase === 'checking', blocked: phase !== 'settled' };
}
