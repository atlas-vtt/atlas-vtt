import type { App, TFile } from 'obsidian';
import type { Asset, AssetService, GroupAsset, SceneAsset, TokenAsset } from './AssetService';
import { belongingsOf, tokenArtwork } from './assetBelongings';
import { mapPathInRecord } from './collectionBundle/collectionReferences';
import { findTokenPlacements, removeTokenPlacements } from './tokenAssetPlacements';
import { belongingsOfDeleted, trashBelongings } from './trashAssetBelongings';
import { assetFilePath, groupTokenRefs } from './vault-sync/assetFiles';

/** What deleting a set of assets takes from an index, by the one rule the confirmation and the delete share. */
export interface WhatGoes {
  /** The records asked for, in the order asked; an id the index lacks is left out. */
  readonly asked: readonly Asset[];
  /** Every record that goes: those asked for, then the encounters their tokens leave empty. */
  readonly records: readonly Asset[];
  /** The index without `records`. */
  readonly remaining: readonly Asset[];
  readonly tokenIds: ReadonlySet<string>;
  /** Art of the tokens that stay: art a deleted token shows among it stays too, since two tokens may name one image. */
  readonly keptArt: ReadonlySet<string>;
  /** Encounters holding any of the tokens, those asked for included. */
  readonly encounters: readonly GroupAsset[];
  /** Those of `encounters` that hold no other token. */
  readonly emptied: readonly GroupAsset[];
}

/** What deleting a set of assets takes: everything its confirmation says and everything the delete does first. */
export interface AssetDeletePlan {
  /** The ids asked for, as the delete is handed them. */
  readonly ids: readonly string[];
  readonly asked: readonly Asset[];
  /** The tokens asked for whose art goes to the trash: art a token that stays shows stays with it. */
  readonly trashedArt: readonly TokenAsset[];
  readonly encounters: readonly GroupAsset[];
  readonly emptied: readonly GroupAsset[];
  /**
   * Scene files that stay and place art that goes; those placements leave them before it does. A
   * scene that goes keeps them, so that restoring it from the trash brings it back whole.
   */
  readonly scenes: readonly TFile[];
}

const isGroup = (asset: Asset): asset is GroupAsset => asset.type === 'encounter' || asset.type === 'player';

function whatGoes(index: readonly Asset[], ids: readonly string[]): WhatGoes {
  const byId = new Map(index.map((asset) => [asset.id, asset]));
  const asked = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
  const tokenIds = new Set(asked.filter((asset) => asset.type === 'token').map((asset) => asset.id));
  const encounters = tokenIds.size === 0 ? [] : index.filter(isGroup).filter((group) => groupTokenRefs(group).some((ref) => tokenIds.has(ref.id)));
  const emptied = encounters.filter((group) => groupTokenRefs(group).every((ref) => tokenIds.has(ref.id)));
  const askedIds = new Set(asked.map((asset) => asset.id));
  const records = [...asked, ...emptied.filter((group) => !askedIds.has(group.id))];
  const going = new Set(records.map((asset) => asset.id));
  const remaining = index.filter((asset) => !going.has(asset.id));
  return { asked, records, remaining, tokenIds, keptArt: tokenArtwork(remaining), encounters, emptied };
}

const trashedImages = (trashedArt: readonly TokenAsset[]): string[] => trashedArt.map((token) => token.imagePath);

/** The files of the scenes among `records`; an older scene record names its map only in its JSON. */
async function sceneFiles(app: App, records: readonly Asset[]): Promise<Set<string>> {
  const scenes = records.filter((asset): asset is SceneAsset => asset.type === 'scene');
  const mapPaths = await Promise.all(scenes.map(async (scene) => (scene.data ? scene.data.mapPath : mapPathInRecord(app, assetFilePath(scene)))));
  return new Set(scenes.flatMap((scene, i) => belongingsOf(scene, { mapPath: mapPaths[i] }).map((file) => file.path)));
}

async function planDelete(app: App, index: readonly Asset[], ids: readonly string[]): Promise<AssetDeletePlan> {
  const goes = whatGoes(index, ids);
  const { asked, encounters, emptied } = goes;
  const trashedArt = asked.filter((asset): asset is TokenAsset => asset.type === 'token' && !!asset.imagePath && !goes.keptArt.has(asset.imagePath));
  const placing = await findTokenPlacements(app, trashedImages(trashedArt));
  const going = placing.length > 0 ? await sceneFiles(app, goes.records) : new Set<string>();
  return { ids: [...ids], asked, trashedArt, encounters, emptied, scenes: placing.filter((file) => !going.has(file.path)) };
}

/** What deleting `ids` takes, read from the index as it is now: what the confirmation shows. */
export async function planAssetDelete(app: App, assetService: AssetService, ids: readonly string[]): Promise<AssetDeletePlan> {
  return planDelete(app, await assetService.getAssets(), ids);
}

/**
 * What deleting the collections `collectionIds` takes: every asset in them, as one delete, so art
 * that two of them share is judged once. The default collection cannot be deleted, so nothing of it
 * is planned.
 */
export async function planCollectionDelete(app: App, assetService: AssetService, collectionIds: readonly string[]): Promise<AssetDeletePlan> {
  const index = await assetService.getAssets();
  const defaultId = assetService.getDefaultCollectionId();
  const deleted = new Set(collectionIds.filter((id) => id !== defaultId));
  return planDelete(app, index, index.filter((asset) => deleted.has(asset.collection)).map((asset) => asset.id));
}

/** Also with no scene to strip: an open view's history may still hold a placement the GM undid. */
async function removePlacements(app: App, plan: AssetDeletePlan): Promise<void> {
  if (plan.trashedArt.length > 0) await removeTokenPlacements(app, plan.scenes, trashedImages(plan.trashedArt));
}

/**
 * Takes the placements `plan` names out of their scenes, then deletes under the index lock
 * (`AssetService.deleteAssets`), which asks `deleteWhatGoes` again of the index as it is then: a
 * library changed while the confirmation was open is deleted by the same rule.
 */
export async function carryOutAssetDelete(app: App, assetService: AssetService, plan: AssetDeletePlan): Promise<void> {
  await removePlacements(app, plan);
  await assetService.deleteAssets(plan.ids);
}

/** Takes the placements `plan` names out of their scenes, then deletes each collection with what it holds. */
export async function carryOutCollectionDelete(app: App, assetService: AssetService, collectionIds: readonly string[], plan: AssetDeletePlan): Promise<void> {
  await removePlacements(app, plan);
  for (const id of collectionIds) await assetService.deleteCollection(id);
}

/**
 * For `AssetService.deleteAssets`, holding the index lock: has `save` take what deleting `ids` from
 * `index` takes out of the index, and only once it is saved trashes their files. A save that fails
 * has trashed nothing, so the delete has not happened, as the error says.
 */
export async function deleteWhatGoes(
  app: App, assetService: AssetService, index: readonly Asset[], ids: readonly string[], save: (goes: WhatGoes) => Promise<void>,
): Promise<void> {
  const goes = whatGoes(index, ids);
  if (goes.records.length === 0) return;
  const belongings = await belongingsOfDeleted(app, assetService, goes);
  await save(goes);
  await trashBelongings(app, belongings);
}
