import type { App, TFile } from 'obsidian';
import type { Asset, AssetService, GroupAsset, TokenAsset } from './AssetService';
import { tokenArtwork } from './assetBelongings';
import { findTokenPlacements, removeTokenPlacements } from './tokenAssetPlacements';
import { trashAssetsBelongings } from './trashAssetBelongings';
import { groupTokenRefs } from './vault-sync/assetFiles';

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
  readonly records: readonly Asset[];
  /** The tokens asked for, by whether their art goes to the trash or stays with a token that keeps it. */
  readonly tokenArt: { readonly goes: readonly TokenAsset[]; readonly stays: readonly TokenAsset[] };
  readonly encounters: readonly GroupAsset[];
  readonly emptied: readonly GroupAsset[];
  /** Scene files placing art that goes; those placements leave them before it does. */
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

const trashedImages = (plan: Pick<AssetDeletePlan, 'tokenArt'>): string[] => plan.tokenArt.goes.map((token) => token.imagePath);

/** What deleting `ids` takes, read from the index as it is now: what the confirmation shows. */
export async function planAssetDelete(app: App, assetService: AssetService, ids: readonly string[]): Promise<AssetDeletePlan> {
  const goes = whatGoes(await assetService.getAssets(), ids);
  const tokens = goes.asked.filter((asset): asset is TokenAsset => asset.type === 'token');
  const artGoes = (token: TokenAsset): boolean => !!token.imagePath && !goes.keptArt.has(token.imagePath);
  const tokenArt = { goes: tokens.filter(artGoes), stays: tokens.filter((token) => !artGoes(token)) };
  const { asked, records, encounters, emptied } = goes;
  return { ids: [...ids], asked, records, tokenArt, encounters, emptied, scenes: await findTokenPlacements(app, trashedImages({ tokenArt })) };
}

/**
 * Takes the placements `plan` names out of their scenes, then deletes under the index lock
 * (`AssetService.deleteAssets`), which asks `trashWhatGoes` again of the index as it is then: a
 * library changed while the confirmation was open is deleted by the same rule.
 */
export async function carryOutAssetDelete(app: App, assetService: AssetService, plan: AssetDeletePlan): Promise<void> {
  if (plan.scenes.length > 0) await removeTokenPlacements(app, plan.scenes, trashedImages(plan));
  await assetService.deleteAssets(plan.ids);
}

/** For `AssetService.deleteAssets`, holding the index lock: trashes the files of what deleting `ids` from `index` takes, and says what that is. */
export async function trashWhatGoes(app: App, assetService: AssetService, index: readonly Asset[], ids: readonly string[]): Promise<WhatGoes> {
  const goes = whatGoes(index, ids);
  if (goes.records.length > 0) await trashAssetsBelongings(app, assetService, goes);
  return goes;
}
