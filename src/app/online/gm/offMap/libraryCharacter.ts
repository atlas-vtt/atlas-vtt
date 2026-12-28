import type { App } from 'obsidian';
import { PartySync } from '../../../campaigns/partyValues/PartySync';
import { CampaignPlay } from '../../../campaigns/campaignPlay';
import { collectionResources } from '../../../resources/collectionResources';
import { statblockResourceValue } from '../../../resources/statblockResourceValues';
import type { ResourceDefinition, ResourceValue } from '../../../resources/resourceTypes';
import { trackedResources } from '../../../resources/trackedResources';
import { AssetService } from '../../../services/AssetService';
import { mapRules } from '../../../services/mapRules';
import { shownFieldsOf, type ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import type { TokenEntity } from '../../../types';

/** What a token id of a character read from the library begins with: no token of a scene has it. */
export const LIBRARY_PREFIX = 'library:';

/** A character as its library token holds it, for a player whose token stands in no shared scene. */
export interface LibraryCharacter {
  /** The token as it would stand on a map, under an id no scene has (`LIBRARY_PREFIX`). */
  readonly token: TokenEntity;
  readonly collection: string;
  readonly definitions: readonly ResourceDefinition[];
  /** The resources no campaign keeps a value of: they read as the statblock starts them. */
  readonly starting: ReadonlySet<string>;
}

/**
 * The character a library token is, while no shared scene holds a token of it: its name and art, and
 * its values as the played campaign keeps them, else as its statblock starts them (`resolved`: its
 * note as it was read, asked for by the reading). Null for a library token that is gone.
 */
export function libraryCharacter(app: App, characterId: string, resolved: (path: string) => ResolvedStatblock | null | undefined): LibraryCharacter | null {
  const assets = AssetService.getInstance(app);
  const asset = assets.loadedTokenAssets().find(({ id }) => id === characterId);
  if (asset === undefined) return null;
  const definitions = collectionResources(mapRules(app, null).settings ?? assets.getCollectionSettings(asset.collection));
  const statblock = asset.statblockPath ? resolved(asset.statblockPath) : null;
  const sync = PartySync.forApp(app);
  const campaignId = sync === undefined ? null : CampaignPlay.forApp(app).playing();
  const kept = campaignId === null ? null : sync?.characterOf({ assetId: asset.id, imagePath: asset.imagePath }) ?? null;
  const tracked = statblock?.source.kind === 'atlas' && statblock.template !== null ? trackedResources(statblock.template, definitions).map(({ definition }) => definition.key) : [];
  const resources: Record<string, ResourceValue> = {};
  const starting = new Set<string>();
  for (const key of [...definitions.map((definition) => definition.key), ...tracked]) {
    const party = campaignId === null || kept === null ? undefined : sync?.value(campaignId, kept, key);
    if (party === undefined) starting.add(key);
    const definition = definitions.find((each) => each.key === key);
    const value = party ?? (statblock && definition ? statblockResourceValue(shownFieldsOf(statblock), definition, statblock.meanings) : null);
    if (value) resources[key] = { current: value.current, max: value.max };
  }
  const token = {
    id: `${LIBRARY_PREFIX}${asset.id}`, kind: 'character', assetId: asset.id, name: asset.name, imagePath: asset.imagePath, x: 0, y: 0, resources,
    ...(asset.showRing === false && { showRing: false }), ...(asset.statblockPath && { statblockPath: asset.statblockPath }),
  } as TokenEntity;
  return { token, collection: asset.collection, definitions, starting };
}
