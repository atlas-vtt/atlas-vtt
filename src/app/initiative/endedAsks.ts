import type { App } from 'obsidian';
import { mapInitiativeRules } from '../services/mapInitiativeRules';
import { onMapRulesChange } from '../services/mapRules';
import type { ViewAtlasStore } from '../storeFactory';
import { goesByNumbers } from './sides';

/**
 * Ends the GM's asks for initiative of the scene in `store` as soon as it no longer goes by numbers: a fight by
 * sides or cards began, or the map plays by rules that have no turn order. Left standing they would only be hidden,
 * and come back with the next rules that have one. Returns what stops it.
 */
export function endAsksWithoutNumbers(app: App, store: ViewAtlasStore): () => void {
  const check = (): void => {
    const { initiative, isMapLoading, mapPath, endInitiativeAsks } = store.getState();
    if (isMapLoading || !initiative.entries.some(({ asked }) => asked !== undefined)) return;
    if (!goesByNumbers(initiative, mapInitiativeRules(app, mapPath))) endInitiativeAsks();
  };
  const stops = [
    onMapRulesChange(app, () => store.getState().mapPath, check),
    store.subscribe((state, before) => {
      if (state.initiative !== before.initiative || state.isMapLoading !== before.isMapLoading) check();
    }),
  ];
  return () => stops.forEach((stop) => stop());
}
