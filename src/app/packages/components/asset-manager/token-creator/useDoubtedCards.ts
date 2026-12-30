import { useCallback, useEffect, useRef } from 'react';
import type { TokenAsset } from '../../../../services/AssetService';
import { forgetUnsettledPreviews, keepUnsettledPreviews, type UnsettledPreview } from './creatorDraft';
import type { CreatedCard, CreatorMode } from './types';

export interface DoubtedCards {
  /** Keeps cards a save may or may not have registered, until the library is asked. */
  readonly keep: (previews: UnsettledPreview[]) => void;
  /** The library holds these cards: they leave the creator, and `onCreated` hears of those a plugin handed over. */
  readonly stored: (ids: readonly string[]) => void;
}

/**
 * The cards of this creator whose save was in doubt. Those a plugin handed over are in no draft another creator would
 * open with, so they go with this one.
 */
export function useDoubtedCards(mode: CreatorMode, removeMany: (ids: readonly string[]) => void, onCreated: ((created: readonly CreatedCard[]) => void) | undefined): DoubtedCards {
  const tried = useRef(new Map<string, TokenAsset>());
  const handed = onCreated !== undefined;
  const keep = useCallback((previews: UnsettledPreview[]): void => {
    for (const { id, record } of previews) if (record?.type === 'token') tried.current.set(id, record);
    keepUnsettledPreviews(mode, previews);
  }, [mode]);
  const stored = useCallback((ids: readonly string[]): void => {
    onCreated?.(ids.flatMap((id) => { const token = tried.current.get(id); return token ? [{ id, token }] : []; }));
    removeMany(ids);
  }, [onCreated, removeMany]);
  useEffect(() => {
    const cards = tried.current;
    return () => { if (handed) forgetUnsettledPreviews(mode, [...cards.keys()]); };
  }, [handed, mode]);
  return { keep, stored };
}
