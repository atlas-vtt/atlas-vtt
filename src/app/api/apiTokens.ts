import { normalizePath, type App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import { convertTokenArt } from '../packages/components/asset-manager/token-creator/tokenImages';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { saveConvertedToken, updateConvertedToken, type TokenRecordChange } from '../services/convertedToken';
import { isArrayBuffer, isRecord, isStringArray } from '../utils/guards';
import { safeRelative } from '../soundLibrary/soundPaths';
import { stillRunning, type Running } from './apiRunning';
import type { CreatedToken, LibraryTokenSummary } from './apiTypes';
import { apiError } from './apiError';
import { REFRESH_ASSETS } from '../services/assetEvents';

const CREATE = 'libraryTokens.create';
const UPDATE = 'libraryTokens.update';
const NO_COLLECTION = 'collectionId names no collection.';

/** Tells the asset manager and every other follower of the library that its tokens changed. */
const assetsChanged = (app: App): void => { app.workspace.trigger(REFRESH_ASSETS); };

/** A token to make as Atlas uses it: checked, and the art's bytes copied. */
interface TokenInput {
  collectionId: string;
  name: string;
  art: File;
  statblockPath?: string;
  tags?: readonly string[];
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Art another plugin handed in, its bytes copied; throws for bytes of no image Atlas reads. */
function readArt(call: string, image: unknown, name: string): File {
  if (!isArrayBuffer(image)) throw apiError(call, 'image is no ArrayBuffer.');
  const bytes = image.slice(0);
  const format = headerOf(new DataView(bytes))?.format;
  if (!format) throw apiError(call, 'image is no PNG, JPEG, WebP, GIF or BMP.');
  return new File([bytes], `${name}.${format}`, { type: `image/${format}` });
}

/** The tags a plugin gives, left out where it gives none; throws for what is no list of texts. */
function readTags(call: string, value: unknown): readonly string[] | undefined {
  if (value !== undefined && !isStringArray(value)) throw apiError(call, 'tags is no list of texts.');
  return value;
}

/** Tags as the token creator gives them (`useAssetTags`): trimmed, none empty, registered in the collection, in its spelling, once each. */
async function registeredTags(assets: AssetService, collectionId: string, tags: readonly string[]): Promise<string[]> {
  const names = new Set<string>();
  for (const tag of tags) if (tag.trim()) names.add((await assets.createTag(collectionId, 'tokens', tag.trim())).name);
  return [...names];
}

/** A note's vault path: inside the vault, ending in `.md` after a name. */
function readStatblockPath(call: string, value: unknown): string {
  const statblockPath = typeof value === 'string' ? safeRelative(normalizePath(value)) : null;
  const fileName = statblockPath?.slice(statblockPath.lastIndexOf('/') + 1).toLowerCase() ?? '';
  if (statblockPath === null || !fileName.endsWith('.md') || fileName === '.md') throw apiError(call, 'statblockPath names no note.');
  return statblockPath;
}

/** The input of `libraryTokens.create` as Atlas uses it; throws, with what is wrong, for one that is no token. */
function readTokenInput(value: unknown): TokenInput {
  if (!isRecord(value)) throw apiError(CREATE, 'the token is no object.');
  const collectionId = nonEmpty(Reflect.get(value, 'collectionId'));
  const name = nonEmpty(Reflect.get(value, 'name'));
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  if (!collectionId) throw apiError(CREATE, NO_COLLECTION);
  if (!name) throw apiError(CREATE, 'the token has no name.');
  const art = readArt(CREATE, Reflect.get(value, 'image'), name);
  const tags = readTags(CREATE, Reflect.get(value, 'tags'));
  return { collectionId, name, art, ...(tags && { tags }), ...(statblock !== undefined && { statblockPath: readStatblockPath(CREATE, statblock) }) };
}

/** A change of `libraryTokens.update` as Atlas uses it: what it changes, at least one thing; throws for input that is no change. */
function readTokenChange(value: unknown): { record: TokenRecordChange; art: File | null; tags: readonly string[] | undefined } {
  if (!isRecord(value)) throw apiError(UPDATE, 'the change is no object.');
  const name: unknown = Reflect.get(value, 'name');
  const image: unknown = Reflect.get(value, 'image');
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  const record: TokenRecordChange = {};
  if (name !== undefined) {
    const read = nonEmpty(name);
    if (!read) throw apiError(UPDATE, 'name is empty.');
    record.name = read;
  }
  if (statblock !== undefined) record.statblockPath = readStatblockPath(UPDATE, statblock);
  const art = image === undefined ? null : readArt(UPDATE, image, record.name ?? 'token');
  const tags = readTags(UPDATE, Reflect.get(value, 'tags'));
  if (!art && !tags && Object.keys(record).length === 0) throw apiError(UPDATE, 'the change names no name, image, statblockPath or tags.');
  return { record, art, tags };
}

async function requireCollection(call: string, assets: AssetService, collectionId: string): Promise<void> {
  if (!(await assets.getCollections()).some((collection) => collection.id === collectionId)) {
    throw apiError(call, `the library has no collection ${collectionId}.`);
  }
}

/** `libraryTokens.list`: the library tokens of a collection, so a plugin can find the ones it made earlier. */
export async function listTokens(app: App, running: Running, collectionId: unknown): Promise<readonly LibraryTokenSummary[]> {
  const id = nonEmpty(collectionId);
  if (!id) throw apiError('libraryTokens.list', NO_COLLECTION);
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection('libraryTokens.list', assets, id));
  const tokens = (await stillRunning(running, assets.getTokenAssets())).filter((token) => token.collection === id);
  // A token's tag is its name or, as the asset manager gives it, its id: listed by name.
  const names = new Map((await stillRunning(running, assets.getCollectionTags(id, 'tokens'))).map((tag) => [tag.id, tag.name]));
  return Object.freeze(tokens.map((token) => Object.freeze({
    id: token.id, name: token.name, imagePath: token.imagePath, tags: Object.freeze(token.tags.map((tag) => names.get(tag) ?? tag)),
    ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }),
  })));
}

/**
 * `libraryTokens.create`: a library token as the token creator makes one by default, its art cropped into
 * the ring. A token made from a statblock links it by `statblockPath`, as the statblock import links
 * one; the note is not read or written, so it may come after the token.
 */
export async function createToken(app: App, running: Running, value: unknown): Promise<CreatedToken> {
  const token = readTokenInput(value);
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
  const converted = await stillRunning(running, convertTokenArt(token.art, true));
  // Written under the index lock, which a delete holds too: a collection deleted while the art converted is not made again.
  const asset = await stillRunning(running, assets.runExclusive(async () => {
    await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
    return saveConvertedToken(app, assets, {
      name: token.name, showRing: true, tags: token.tags ? await registeredTags(assets, token.collectionId, token.tags) : [], collection: token.collectionId,
      ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }),
    }, converted);
  }));
  assetsChanged(app);
  return Object.freeze({ id: asset.id, imagePath: asset.imagePath });
}

/**
 * `libraryTokens.remove`: deletes the library tokens `ids` names, each with what the asset service deletes
 * with it (its art and thumbnail where no other token uses them, its place in encounters). Map
 * placements are not looked for, unlike the asset manager's Delete: the tokens it is for were made
 * a moment ago, and that search reads every map file of the vault.
 */
export async function removeTokens(app: App, running: Running, ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw apiError('libraryTokens.remove', 'ids is no list of token ids.');
  const wanted = new Set<string>(ids);
  const assets = AssetService.getInstance(app);
  const tokens = (await stillRunning(running, assets.getAssets())).filter((asset): asset is TokenAsset => asset.type === 'token' && wanted.has(asset.id));
  if (tokens.length === 0) return;
  await stillRunning(running, assets.deleteAssets(tokens.map((token) => token.id)));
  assetsChanged(app);
}

/**
 * `libraryTokens.update`: changes a library token in place, so encounters and placed tokens keep it
 * (`updateConvertedToken`); new art is converted as `create` converts it. Null for an id that names
 * no token.
 */
export async function updateToken(app: App, running: Running, id: unknown, value: unknown): Promise<CreatedToken | null> {
  if (typeof id !== 'string') throw apiError(UPDATE, 'id is no token id.');
  const change = readTokenChange(value);
  const assets = AssetService.getInstance(app);
  if ((await stillRunning(running, assets.getAssetById(id)))?.type !== 'token') return null;
  const converted = change.art && await stillRunning(running, convertTokenArt(change.art, true));
  // Read again under the index lock, which a delete and every other change of the API hold too: the token as it is now.
  const updated = await stillRunning(running, assets.runExclusive(async () => {
    const token = await stillRunning(running, assets.getAssetById(id));
    if (token?.type !== 'token') return null;
    const tags = change.tags && await registeredTags(assets, token.collection, change.tags);
    return updateConvertedToken(app, assets, token, { ...change.record, ...(tags && { tags }) }, converted);
  }));
  if (!updated) return null;
  assetsChanged(app);
  return Object.freeze({ id: updated.id, imagePath: updated.imagePath });
}
