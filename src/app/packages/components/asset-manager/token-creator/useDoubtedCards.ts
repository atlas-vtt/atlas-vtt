import { useCallback, useRef } from 'react';
import type { TokenAsset } from '../../../../services/AssetService';
import { keepUnsettledPreviews, type DraftOwner, type UnsettledPreview } from './creatorDraft';
import type { HandedCards } from './types';

export interface DoubtedCards {
  /** Keeps cards a save may or may not have registered, until the library is asked. */
  readonly keep: (previews: UnsettledPreview[]) => void;
  /** The library holds these cards: they leave the creator, and the plugin that handed them over hears of them. */
  readonly stored: (ids: readonly string[]) => void;
}

/** The cards of a creator whose save was in doubt, kept as `owner`'s. */
export function useDoubtedCards(owner: DraftOwner, removeMany: (ids: readonly string[]) => void, onCreated: HandedCards['onCreated'] | undefined): DoubtedCards {
  const tried = useRef(new Map<string, TokenAsset>());
  const keep = useCallback((previews: UnsettledPreview[]): void => {
    for (const { id, record } of previews) if (record?.type === 'token') tried.current.set(id, record);
    keepUnsettledPreviews(owner, previews);
  }, [owner]);
  const stored = useCallback((ids: readonly string[]): void => {
    onCreated?.(ids.flatMap((id) => { const token = tried.current.get(id); return token ? [{ id, token }] : []; }));
    removeMany(ids);
  }, [onCreated, removeMany]);
  return { keep, stored };
}
