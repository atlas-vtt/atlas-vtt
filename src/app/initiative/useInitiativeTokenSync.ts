import { useEffect } from 'react';
import { useAtlasStore, useViewStoreHook } from '../react/ViewStoreContext';
import { useTokensIgnoringPlaces } from '../react/hooks/useTokensIgnoringPlaces';
import type { TokenEntity } from '../types';
import type { InitiativeEntry } from '../types/initiativeTypes';
import { entryToken } from './party';
import { initiativeEntryForToken } from '../stores/initiativeEntries';
import { offMapWithoutEntry } from './offMapCombatants';

/**
 * Keeps the tracker's entries in step with their tokens while the tracker is mounted. A token on
 * the map is never given an entry here: the GM chooses the combatants. The entry of a deleted token
 * goes with it in the store itself (`stores/combatantTokens.ts`).
 */
export function useInitiativeTokenSync(tokens: Record<string, TokenEntity>, entries: InitiativeEntry[]): void {
  const updateInitiativeEntry = useAtlasStore((s) => s.updateInitiativeEntry);
  const addToInitiative = useAtlasStore((s) => s.addToInitiative);
  const store = useViewStoreHook();
  const isMapLoading = useAtlasStore((s) => s.isMapLoading);

  // A combatant kept beside the map is shown by its entry alone: one an undo brought back without it is listed again
  useEffect(() => {
    if (isMapLoading) return;
    for (const token of offMapWithoutEntry(tokens, store.getState().initiative.entries)) addToInitiative(initiativeEntryForToken(token));
  }, [tokens, isMapLoading, store, addToInitiative]);

  // Entries follow their token's name, image and statblock; resources are read from the token itself
  useEffect(() => {
    entries.forEach((entry) => {
      const token = entryToken(tokens, entry);
      if (!token) return;

      const updates: Partial<InitiativeEntry> = {};

      if (entry.imagePath !== token.imagePath) {
        updates.imagePath = token.imagePath;
      }

      if (token.kind === 'character') {
        if (entry.name !== token.name) {
          updates.name = token.name;
        }

        const tokenStatblockPath = token.statblockPath?.trim() ? token.statblockPath : undefined;

        if (entry.statblockPath !== tokenStatblockPath) {
          updates.statblockPath = tokenStatblockPath;
        }
      }

      if (Object.keys(updates).length > 0) {
        updateInitiativeEntry(entry.id, updates);
      }
    });
  }, [tokens, entries, updateInitiativeEntry]);
}

/** Keeps the entries in step with their tokens, drawn or not: the tracker itself reads tokens only while it is drawn. */
export function InitiativeTokenSync(): null {
  const tokens = useTokensIgnoringPlaces();
  const entries = useAtlasStore((s) => s.initiative.entries);
  useInitiativeTokenSync(tokens, entries);
  return null;
}
