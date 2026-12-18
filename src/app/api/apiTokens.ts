import { normalizePath, type App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import { convertTokenArt } from '../packages/components/asset-manager/token-creator/tokenImages';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { saveConvertedToken, updateConvertedToken, type TokenRecordChange } from '../services/convertedToken';
import { isRecord } from '../utils/guards';
import { safeRelative } from '../soundLibrary/soundPaths';
import { stillRunning, type Running } from './apiRunning';
import type { CreatedToken, LibraryTokenSummary } from './apiTypes';

/** A token to make as Atlas uses it: checked, and the art's bytes copied. */
interface TokenInput {
  collectionId: string;
  name: string;
  art: File;
  statblockPath?: string;
}

/** Bytes another plugin handed in, from whichever window made them. */
function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Art another plugin handed in, its bytes copied; throws for bytes of no image Atlas reads. */
function readArt(call: string, image: unknown, name: string): File {
  if (!isArrayBuffer(image)) throw new Error(`Atlas ${call}: image is no ArrayBuffer.`);
  const bytes = image.slice(0);
  const format = headerOf(new DataView(bytes))?.format;
  if (!format) throw new Error(`Atlas ${call}: image is no PNG, JPEG, WebP, GIF or BMP.`);
  return new File([bytes], `${name}.${format}`, { type: `image/${format}` });
}

/** A note's vault path: inside the vault, ending in `.md` after a name. */
function readStatblockPath(call: string, value: unknown): string {
  const statblockPath = typeof value === 'string' ? safeRelative(normalizePath(value)) : null;
  const fileName = statblockPath?.slice(statblockPath.lastIndexOf('/') + 1).toLowerCase() ?? '';
  if (statblockPath === null || !fileName.endsWith('.md') || fileName === '.md') throw new Error(`Atlas ${call}: statblockPath names no note.`);
  return statblockPath;
}

/** The input of `libraryTokens.create` as Atlas uses it; throws, with what is wrong, for one that is no token. */
function readTokenInput(value: unknown): TokenInput {
  if (!isRecord(value)) throw new Error('Atlas libraryTokens.create: the token is no object.');
  const collectionId = nonEmpty(Reflect.get(value, 'collectionId'));
  const name = nonEmpty(Reflect.get(value, 'name'));
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  if (!collectionId) throw new Error('Atlas libraryTokens.create: collectionId names no collection.');
  if (!name) throw new Error('Atlas libraryTokens.create: the token has no name.');
  const art = readArt('libraryTokens.create', Reflect.get(value, 'image'), name);
  if (statblock === undefined) return { collectionId, name, art };
  return { collectionId, name, art, statblockPath: readStatblockPath('libraryTokens.create', statblock) };
}

/** A change of `libraryTokens.update` as Atlas uses it: what it changes, at least one thing; throws for input that is no change. */
function readTokenChange(value: unknown): { record: TokenRecordChange; art: File | null } {
  if (!isRecord(value)) throw new Error('Atlas libraryTokens.update: the change is no object.');
  const name: unknown = Reflect.get(value, 'name');
  const image: unknown = Reflect.get(value, 'image');
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  const record: TokenRecordChange = {};
  if (name !== undefined) {
    const read = nonEmpty(name);
    if (!read) throw new Error('Atlas libraryTokens.update: name is empty.');
    record.name = read;
  }
  if (statblock !== undefined) record.statblockPath = readStatblockPath('libraryTokens.update', statblock);
  const art = image === undefined ? null : readArt('libraryTokens.update', image, record.name ?? 'token');
  if (!art && Object.keys(record).length === 0) throw new Error('Atlas libraryTokens.update: the change names no name, image or statblockPath.');
  return { record, art };
}

async function requireCollection(call: string, assets: AssetService, collectionId: string): Promise<void> {
  if (!(await assets.getCollections()).some((collection) => collection.id === collectionId)) {
    throw new Error(`Atlas ${call}: the library has no collection ${collectionId}.`);
  }
}

/** `libraryTokens.list`: the library tokens of a collection, so a plugin can find the ones it made earlier. */
export async function listTokens(app: App, running: Running, collectionId: unknown): Promise<readonly LibraryTokenSummary[]> {
  const id = nonEmpty(collectionId);
  if (!id) throw new Error('Atlas libraryTokens.list: collectionId names no collection.');
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection('libraryTokens.list', assets, id));
  const tokens = (await stillRunning(running, assets.getTokenAssets())).filter((token) => token.collection === id);
  return Object.freeze(tokens.map((token) => Object.freeze({
    id: token.id, name: token.name, imagePath: token.imagePath,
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
      name: token.name, showRing: true, tags: [], collection: token.collectionId,
      ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }),
    }, converted);
  }));
  app.workspace.trigger('atlas-vtt:refresh-assets');
  return Object.freeze({ id: asset.id, imagePath: asset.imagePath });
}

/**
 * `libraryTokens.remove`: deletes the library tokens `ids` names, each with what the asset service deletes
 * with it (its art and thumbnail where no other token uses them, its place in encounters). Map
 * placements are not looked for, unlike the asset manager's Delete: the tokens it is for were made
 * a moment ago, and that search reads every map file of the vault.
 */
export async function removeTokens(app: App, running: Running, ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw new Error('Atlas libraryTokens.remove: ids is no list of token ids.');
  const wanted = new Set<string>(ids);
  const assets = AssetService.getInstance(app);
  const tokens = (await stillRunning(running, assets.getAssets())).filter((asset): asset is TokenAsset => asset.type === 'token' && wanted.has(asset.id));
  if (tokens.length === 0) return;
  await stillRunning(running, assets.deleteAssets(tokens.map((token) => token.id)));
  app.workspace.trigger('atlas-vtt:refresh-assets');
}

/**
 * `libraryTokens.update`: changes a library token in place, so encounters and placed tokens keep it
 * (`updateConvertedToken`); new art is converted as `create` converts it. Null for an id that names
 * no token.
 */
export async function updateToken(app: App, running: Running, id: unknown, value: unknown): Promise<CreatedToken | null> {
  if (typeof id !== 'string') throw new Error('Atlas libraryTokens.update: id is no token id.');
  const change = readTokenChange(value);
  const assets = AssetService.getInstance(app);
  if ((await stillRunning(running, assets.getAssetById(id)))?.type !== 'token') return null;
  const converted = change.art && await stillRunning(running, convertTokenArt(change.art, true));
  // Read again under the index lock, which a delete and every other change of the API hold too: the token as it is now.
  const updated = await stillRunning(running, assets.runExclusive(async () => {
    const token = await stillRunning(running, assets.getAssetById(id));
    return token?.type === 'token' ? updateConvertedToken(app, assets, token, change.record, converted) : null;
  }));
  if (!updated) return null;
  app.workspace.trigger('atlas-vtt:refresh-assets');
  return Object.freeze({ id: updated.id, imagePath: updated.imagePath });
}
