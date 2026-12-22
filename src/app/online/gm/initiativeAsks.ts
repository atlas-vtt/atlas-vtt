import { initiativeRulesForMap } from '../../gameSystems/initiativeRules';
import { nameplateShownToPlayers } from '../../pixi/token-renderer/nameplateVisibility';
import { MAX_NAME, type RollAsk } from '../protocol/index.ts';
import type { MapLayerSource } from './atlasMapLayers.ts';
import type { SceneStore } from './atlasView.ts';
import { standingAsks, type InitiativeAsksPorts } from './PlayerInitiative.ts';
import type { AtlasInputs } from './sceneSignal.ts';

export interface SceneAsksPorts {
  /** The shared tab's map with its rules, or null while it cannot be read. */
  mapLayers(): MapLayerSource | null;
  atlas(): Pick<AtlasInputs, 'settings'>;
}

/** What says which rolls the shared scene's tracker waits for from players. */
export function asksPorts(store: SceneStore, ports: SceneAsksPorts): InitiativeAsksPorts {
  return {
    tab: () => store.getState(),
    rules: () => {
      const layers = ports.mapLayers();
      return initiativeRulesForMap(layers?.rules() ?? null, layers?.presets() ?? [], store.getState().mapPath);
    },
    taken: () => ports.atlas().settings.playersRollInitiative === true,
  };
}

/** The initiative the GM asks for each token now, by GM id, as its player is told it: the token's name only where players read it. */
export function sharedAsks(store: SceneStore, ports: SceneAsksPorts): ReadonlyMap<string, readonly RollAsk[]> {
  const asks = new Map<string, RollAsk[]>();
  const { objects, tokenSettings } = store.getState();
  for (const { id, tokenId, formula } of standingAsks(asksPorts(store, ports))) {
    const token = objects.tokens[tokenId];
    const named = token?.kind === 'character' && nameplateShownToPlayers(token, tokenSettings?.showNameplates ?? false, ports.atlas().settings.showNames);
    const ask: RollAsk = { id, formula, ...(named && token.name !== '' && { name: token.name.slice(0, MAX_NAME) }) };
    asks.set(tokenId, [...(asks.get(tokenId) ?? []), ask]);
  }
  return asks;
}
