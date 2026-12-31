import type { App, TFile } from 'obsidian';
import type { Asset, AssetService, EncounterTokenRef, GroupAsset, SceneAsset, TokenAsset } from './AssetService';
import { belongingsOf, tokenArtwork } from './assetBelongings';
import { mapPathInRecord } from './collectionBundle/collectionReferences';
import { findTokenPlacements, removeTokenPlacements } from './tokenAssetPlacements';
import type { TokenStatblockLinkService } from './TokenStatblockLinkService';
import { sameTokenImage } from './tokenImagePaths';
import { collectionFolderPath } from './assetPaths';
import { belongingsOfDeleted, trashBelongings } from './trashAssetBelongings';
import { assetFilePath, presentTokenRefs } from './vault-sync/assetFiles';
import { descriptionAfter } from '../encounters/encounterDescription';
import { redrawEncounterThumbnail } from '../encounters/storedEncounterThumbnail';
import { runInBackground } from '../utils/backgroundTask';
import { normalizeImagePath } from '../utils/pathUtils';
import { trashVaultItem } from '../utils/trashVaultItem';
import { tokensDeleted } from './tokenDeletes';
import { keepLooksOfDeleted } from './tokenLooks/looksOfDeleted';

/** What deleting a set of assets takes from an index, by the one rule the confirmation and the delete share. */
export interface WhatGoes {
  /** The records asked for, in the order asked; an id the index lacks is left out. */
  readonly asked: readonly Asset[];
  /** Every record that goes: those asked for, then the encounters their tokens leave empty. */
  readonly records: readonly Asset[];
  /** The index without `records`. */
  readonly remaining: readonly Asset[];
  /** Art of the tokens that stay: art a deleted token shows among it stays too, since two tokens may name one image. */
  readonly keptArt: ReadonlySet<string>;
  /** An encounter of `encounters` once the tokens left it (`leftBy`). */
  readonly left: (encounter: Asset) => Asset;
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
  /** Statblock notes that stay and whose picture is art that goes: it leaves them as unlinking the token takes it. */
  readonly notes: readonly TFile[];
}

const isGroup = (asset: Asset): asset is GroupAsset => asset.type === 'encounter' || asset.type === 'player';

/** The tokens asked for whose art goes to the trash: art a token that stays shows stays with it. */
const trashedArtOf = ({ asked, keptArt }: Pick<WhatGoes, 'asked' | 'keptArt'>): TokenAsset[] =>
  asked.filter((asset): asset is TokenAsset => asset.type === 'token' && !!asset.imagePath && !keptArt.has(asset.imagePath));

/**
 * Whether a token reference leaves with the delete. One whose `id` is a library token's stands for
 * that token, as the asset manager and a map save store it, and leaves exactly when that token is
 * deleted. Any other was saved from a map by an older Atlas under its placement's id and goes as the
 * placement does: exactly when its art goes to the trash, paths compared as the placement strip
 * compares them.
 */
function leavesWith(index: readonly Asset[], goes: Pick<WhatGoes, 'asked' | 'keptArt'>): (ref: EncounterTokenRef | null) => boolean {
  const library = new Set(index.filter((asset) => asset.type === 'token').map((asset) => asset.id));
  const deleted = new Set(goes.asked.filter((asset) => asset.type === 'token').map((asset) => asset.id));
  const trashed = new Set(trashedArtOf(goes).map((token) => normalizeImagePath(token.imagePath)));
  return (ref) => {
    // A damaged encounter may hold an entry that is no reference: it is left where it is.
    if (!ref) return false;
    return library.has(ref.id) ? deleted.has(ref.id) : trashed.has(normalizeImagePath(ref.imagePath));
  };
}

/**
 * `asset`, a group, once the references `leaves` picks left both its token lists: a description
 * Atlas wrote for its tokens follows them, one the GM wrote stays.
 */
function leftBy(asset: Asset, leaves: (ref: EncounterTokenRef) => boolean, now: number): Asset {
  if (!isGroup(asset)) return asset;
  const left = { ...asset, modifiedAt: now };
  if (Array.isArray(asset.tokens)) left.tokens = asset.tokens.filter((ref) => !leaves(ref));
  if (asset.data && Array.isArray(asset.data.tokens)) left.data = { ...asset.data, tokens: asset.data.tokens.filter((ref) => !leaves(ref)) };
  if (left.type !== 'encounter' || left.data?.description === undefined) return left;
  return { ...left, data: { ...left.data, description: descriptionAfter(left.data.description, presentTokenRefs(asset), presentTokenRefs(left)) } };
}

function whatGoes(index: readonly Asset[], ids: readonly string[]): WhatGoes {
  const byId = new Map(index.map((asset) => [asset.id, asset]));
  const asked = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
  const askedIds = new Set(asked.map((asset) => asset.id));
  const keptArt = tokenArtwork(index.filter((asset) => !askedIds.has(asset.id)));
  const leaves = leavesWith(index, { asked, keptArt });
  const encounters = asked.some((asset) => asset.type === 'token') ? index.filter(isGroup).filter((group) => presentTokenRefs(group).some(leaves)) : [];
  const emptied = encounters.filter((group) => presentTokenRefs(group).every(leaves));
  const records = [...asked, ...emptied.filter((group) => !askedIds.has(group.id))];
  const going = new Set(records.map((asset) => asset.id));
  const remaining = index.filter((asset) => !going.has(asset.id));
  return { asked, records, remaining, keptArt, left: (encounter) => leftBy(encounter, leaves, Date.now()), encounters, emptied };
}

const trashedImages = (trashedArt: readonly TokenAsset[]): string[] => trashedArt.map((token) => token.imagePath);

/** The files of the scenes among `records`; an older scene record names its map only in its JSON. */
async function sceneFiles(app: App, records: readonly Asset[]): Promise<Set<string>> {
  const scenes = records.filter((asset): asset is SceneAsset => asset.type === 'scene');
  const mapPaths = await Promise.all(scenes.map(async (scene) => (scene.data ? scene.data.mapPath : mapPathInRecord(app, assetFilePath(scene)))));
  return new Set(scenes.flatMap((scene, i) => belongingsOf(scene, { mapPath: mapPaths[i] }).map((file) => file.path)));
}

/** Loaded only for a token linked to a statblock: the link service brings the statblock importer and the token creator along. */
const statblockLinks = async (app: App): Promise<TokenStatblockLinkService> => (await import('./TokenStatblockLinkService')).TokenStatblockLinkService.getInstance(app);

/** The statblock notes linked to `trashedArt` whose picture is that art (`TokenStatblockLinkService.releaseStatblockImage`). */
async function notesShowing(app: App, trashedArt: readonly TokenAsset[]): Promise<TFile[]> {
  if (!trashedArt.some((token) => token.statblockPath)) return [];
  const links = await statblockLinks(app);
  const notes = new Map<string, TFile>();
  for (const token of trashedArt) {
    const note = token.statblockPath ? app.vault.getFileByPath(token.statblockPath) : null;
    const picture = note ? links.readStatblockImage(note) : null;
    if (note && picture && sameTokenImage(picture, token.imagePath)) notes.set(note.path, note);
  }
  return [...notes.values()];
}

async function planDelete(app: App, index: readonly Asset[], ids: readonly string[]): Promise<AssetDeletePlan> {
  const goes = whatGoes(index, ids);
  const { asked, encounters, emptied } = goes;
  const trashedArt = trashedArtOf(goes);
  const placing = await findTokenPlacements(app, trashedImages(trashedArt));
  const going = placing.length > 0 ? await sceneFiles(app, goes.records) : new Set<string>();
  return { ids: [...ids], asked, trashedArt, encounters, emptied, scenes: placing.filter((file) => !going.has(file.path)), notes: await notesShowing(app, trashedArt) };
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
  const plan = await planDelete(app, index, index.filter((asset) => deleted.has(asset.collection)).map((asset) => asset.id));
  // A note in a deleted collection's folder goes to the trash with it, as it was.
  const going = [...deleted].map((id) => `${collectionFolderPath(id)}/`);
  return { ...plan, notes: plan.notes.filter((note) => !going.some((folder) => note.path.startsWith(folder))) };
}

/**
 * What leaves with the art a delete trashes, once the index no longer names its tokens and before
 * the art goes: its placements on the scenes `plan` names, and the picture of the notes it names.
 */
function leavingWithArt(app: App, plan: AssetDeletePlan): NonNullable<DeleteOptions['beforeTrash']> {
  const notes = new Set(plan.notes.map((note) => note.path));
  const planned = new Set(plan.trashedArt.map((token) => token.id));
  return async (goes, trashed) => {
    const art = trashedArtOf(goes);
    if (art.length === 0) return;
    // A token that came into a deleted collection while the confirmation was open goes too: its scenes are read now.
    const unplanned = trashedImages(art.filter((token) => !planned.has(token.id)));
    const scenes = unplanned.length > 0 ? [...plan.scenes, ...(await findTokenPlacements(app, unplanned))] : plan.scenes;
    // Also with no scene the plan saw: an open view may show a placement not saved yet, or its history one the GM undid.
    await removeTokenPlacements(app, scenes, trashedImages(art), trashed);
    const released = art.flatMap(({ statblockPath, imagePath }) => (statblockPath && notes.has(statblockPath) ? [{ statblockPath, imagePath }] : []));
    if (released.length === 0) return;
    const links = await statblockLinks(app);
    for (const { statblockPath, imagePath } of released) {
      try {
        await links.releaseStatblockImage(statblockPath, imagePath);
      } catch (error) {
        console.error(`[assetDelete] Could not take the deleted art out of ${statblockPath}:`, error);
      }
    }
  };
}

/**
 * Deletes under the index lock (`AssetService.deleteAssets`), which asks `deleteWhatGoes` again of
 * the index as it is then, so a library changed while the confirmation was open is deleted by the
 * same rule, and takes what leaves with the art out of the scenes and notes `plan` names.
 */
export async function carryOutAssetDelete(app: App, assetService: AssetService, plan: AssetDeletePlan): Promise<void> {
  redrawThumbnailsOfLeft(app, assetService, await assetService.deleteAssets(plan.ids, { beforeTrash: leavingWithArt(app, plan) }));
}

/**
 * Deletes the collections with all they hold as one delete: what they hold when it runs under the
 * index lock, not what `plan` saw. A save that fails leaves every one whole.
 */
export async function carryOutCollectionDelete(app: App, assetService: AssetService, collectionIds: readonly string[], plan: AssetDeletePlan): Promise<void> {
  const done = await assetService.deleteAssets([], { collections: collectionIds, beforeTrash: leavingWithArt(app, plan) });
  redrawThumbnailsOfLeft(app, assetService, done);
  // The vault check takes a folder left over in again, as a collection of what it still holds.
  if (done && done.foldersLeft.length > 0) throw new Error(`[assetDelete] Could not trash the folders of ${done.foldersLeft.join(', ')}`);
}

/**
 * Draws anew the thumbnail of every encounter that stays and that the tokens of a delete left, as
 * editing it does. In the background: the delete is done, and an encounter whose thumbnail cannot
 * be drawn keeps the old one.
 */
function redrawThumbnailsOfLeft(app: App, assetService: AssetService, goes: WhatGoes | null): void {
  const going = new Set(goes?.records.map((asset) => asset.id));
  const left = (goes?.encounters ?? []).filter((group) => group.type === 'encounter' && !going.has(group.id));
  if (left.length === 0) return;
  runInBackground((async () => {
    for (const encounter of left) {
      try {
        await redrawEncounterThumbnail(app, assetService, encounter.id);
      } catch (error) {
        console.error(`[assetDelete] Could not draw the thumbnail of ${encounter.id} anew:`, error);
      }
    }
  })(), 'Drawing the thumbnails of encounters a delete took tokens out of');
}

/** What a delete did: what went, and the deleted collections whose folder could not be trashed. */
export interface DoneDelete extends WhatGoes {
  readonly foldersLeft: readonly string[];
}

export interface DeleteOptions {
  /** Collections deleted with all they hold: they leave the index in the same save, and their folders go last. */
  readonly collections?: readonly string[];
  /** Runs once the index is saved, before the files go; `trashed` tells the paths that go to the trash. */
  readonly beforeTrash?: ((goes: WhatGoes, trashed: (path: string) => boolean) => Promise<void>) | undefined;
}

/**
 * For `AssetService.deleteAssets`, holding the index lock: has `save` take what deleting `ids` from
 * `index` takes, and the collections, out of the index, and only once it is saved runs `beforeTrash`
 * and trashes the files and the collections' folders. A save that fails has changed nothing, so the
 * delete has not happened, as the error says. What shows the art leaves before it goes: a token whose
 * art is gone fails to load wherever a scene draws it anew, and a note shows "Art not found".
 */
export async function deleteWhatGoes(
  app: App, assetService: AssetService, index: readonly Asset[],
  { ids, collections = [], beforeTrash, save }: DeleteOptions & { ids: readonly string[]; save: (goes: WhatGoes) => Promise<void> },
): Promise<DoneDelete | null> {
  const goes = whatGoes(index, ids);
  if (goes.records.length === 0 && collections.length === 0) return null;
  const belongings = await belongingsOfDeleted(app, assetService, goes);
  await save(goes);
  tokensDeleted(app, goes.asked.flatMap((asset) => asset.type === 'token' ? [asset.id] : []));
  // Saved, the delete has happened: what follows is carried through whatever fails in it. A scene
  // that keeps a placement of trashed art shows the missing-assets notice when it is next opened.
  try {
    await keepLooksOfDeleted(app, index, goes);
  } catch (error) {
    console.error('[assetDelete] The placements of the deleted tokens could not all keep their look:', error);
  }
  const folders = collections.map((id) => `${collectionFolderPath(id)}/`);
  try {
    await beforeTrash?.(goes, (path) => belongings.paths.has(path) || folders.some((folder) => path.startsWith(folder)));
  } catch (error) {
    console.error('[assetDelete] What leaves with the deleted art could not all leave:', error);
  }
  await trashBelongings(app, belongings);
  const foldersLeft: string[] = [];
  for (const id of collections) if (!(await trashCollectionFolder(app, id))) foldersLeft.push(id);
  return { ...goes, foldersLeft };
}

/**
 * False when the folder could not be trashed: it is left over without a collection, and the vault
 * check takes it in again as a collection of what it still holds, as it does any folder that appears there.
 */
async function trashCollectionFolder(app: App, collectionId: string): Promise<boolean> {
  const folder = app.vault.getFolderByPath(collectionFolderPath(collectionId));
  try {
    if (folder) await trashVaultItem(app, folder);
    return true;
  } catch (error) {
    console.error(`[assetDelete] Could not trash the folder of the deleted collection ${collectionId}:`, error);
    return false;
  }
}
