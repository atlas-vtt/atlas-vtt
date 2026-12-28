import type { Campaign, StoredCampaign } from './campaignTypes';
import { isAssetId } from './campaignValues';

/** The most world maps a campaign holds: each is a leaf the players switch to. */
export const MAX_WORLD_MAPS = 8;

/**
 * A campaign's world maps as its file has them. `worldMaps` is their order, and `worldMap` one of them:
 * the only one an older Atlas knows and shows, and the one players' pins that name no map stand on, so
 * it stays while the order changes. A file with `worldMap` alone is a list of one; one an older Atlas
 * chose since comes first.
 */
export function readWorldMaps(stored: StoredCampaign): Pick<Campaign, 'worldMap' | 'worldMaps' | 'pinsMap'> {
  const listed = [...new Set((Array.isArray(stored.worldMaps) ? stored.worldMaps : []).filter(isAssetId))];
  const own = isAssetId(stored.worldMap) ? stored.worldMap : undefined;
  const order = (own === undefined || listed.includes(own) ? listed : [own, ...listed]).slice(0, MAX_WORLD_MAPS);
  const [first] = order;
  if (first === undefined) return {};
  const pinsMap = own !== undefined && order.includes(own) ? own : first;
  return { worldMap: first, ...(order.length > 1 && { worldMaps: order }), ...(pinsMap !== first && { pinsMap }) };
}

/** Every world map of a campaign, in the GM's order. */
export const worldMapsOf = ({ worldMap, worldMaps }: Pick<Campaign, 'worldMap' | 'worldMaps'>): readonly string[] => worldMaps ?? (worldMap === undefined ? [] : [worldMap]);

/**
 * The stored campaign with `order` as its world maps. The one players' loose pins stand on stays while it
 * is among them; one another took the place of (a map made a scene) gives them to that, one taken out to
 * the first.
 */
export function withWorldMaps(stored: StoredCampaign, order: readonly string[]): StoredCampaign {
  const { worldMap: _own, worldMaps: _order, ...rest } = stored;
  const now = readWorldMaps(stored);
  const before = worldMapsOf(now);
  const ids = [...new Set(order.filter(isAssetId))].slice(0, MAX_WORLD_MAPS);
  const [first] = ids;
  if (first === undefined) return rest;
  const own = now.pinsMap ?? now.worldMap;
  const swapped = own !== undefined && before.length === ids.length ? ids[before.indexOf(own)] : undefined;
  const pinsMap = own !== undefined && ids.includes(own) ? own : swapped ?? first;
  return { ...rest, worldMap: pinsMap, ...(ids.length > 1 && { worldMaps: ids }) };
}
