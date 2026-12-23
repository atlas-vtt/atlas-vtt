import { normalizePath, type App } from 'obsidian';
import { convertTokenArt } from '../packages/components/asset-manager/token-creator/tokenImages';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { saveConvertedToken, updateConvertedToken, type TokenRecordChange } from '../services/convertedToken';
import { isRecord } from '../utils/guards';
import { safeRelative } from '../soundLibrary/soundPaths';
import { stillRunning, type Running } from './apiRunning';
import type { CreatedToken, LibraryTokenSummary } from './apiTypes';
import { apiError } from './apiError';
import { assetsChanged, NO_COLLECTION, nonEmpty, readArt, readTags, registeredTags, requireCollection } from './apiLibraryShared';
import { checkLookRing, lookSummary, lookWithInput, readLookInput, storedPictures, type ReadLook } from './apiLooks';
import { apiLookWithVellum } from './apiVellum';
import { WrittenPictures } from './apiPictures';
import { TOKEN_SIZES } from './apiLibraryTypes';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { setLibraryTokenLook } from '../services/tokenRingSync';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { trashReplacedLookPictures } from '../services/tokenLooks/replacedLookPictures';

const CREATE = 'libraryTokens.create';
const UPDATE = 'libraryTokens.update';

/** A token to make as Atlas uses it: checked, and the art's bytes copied. */
interface TokenInput {
  collectionId: string;
  name: string;
  art: File;
  statblockPath?: string;
  tags?: readonly string[];
  look?: ReadLook;
  size?: number;
}

/** A footprint of `TOKEN_SIZES`; throws for any other. */
function readSize(call: string, value: unknown): number {
  if (typeof value !== 'number' || !TOKEN_SIZES.includes(value)) throw apiError(call, `size is none of ${TOKEN_SIZES.join(', ')}.`);
  return value;
}

/** A note's vault path: inside the vault, ending in `.md` after a name. */
function readStatblockPath(call: string, value: unknown): string {
  const statblockPath = typeof value === 'string' ? safeRelative(normalizePath(value)) : null;
  const fileName = statblockPath?.slice(statblockPath.lastIndexOf('/') + 1).toLowerCase() ?? '';
  if (statblockPath === null || !fileName.endsWith('.md') || fileName === '.md') throw apiError(call, 'statblockPath names no note.');
  return statblockPath;
}

/** The input of `libraryTokens.create` as Atlas uses it; throws, with what is wrong, for one that is no token. */
function readTokenInput(app: App, value: unknown): TokenInput {
  if (!isRecord(value)) throw apiError(CREATE, 'the token is no object.');
  const collectionId = nonEmpty(Reflect.get(value, 'collectionId'));
  const name = nonEmpty(Reflect.get(value, 'name'));
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  if (!collectionId) throw apiError(CREATE, NO_COLLECTION);
  if (!name) throw apiError(CREATE, 'the token has no name.');
  const art = readArt(CREATE, Reflect.get(value, 'image'), name);
  const tags = readTags(CREATE, Reflect.get(value, 'tags'));
  const look: unknown = Reflect.get(value, 'look');
  const size: unknown = Reflect.get(value, 'size');
  return {
    collectionId, name, art, ...(tags && { tags }), ...(statblock !== undefined && { statblockPath: readStatblockPath(CREATE, statblock) }),
    ...(look !== undefined && { look: readLookInput(app, CREATE, look) }), ...(size !== undefined && { size: readSize(CREATE, size) }),
  };
}

/** A change of `libraryTokens.update` as Atlas uses it: what it changes, at least one thing; throws for input that is no change. */
function readTokenChange(app: App, value: unknown): { record: TokenRecordChange; art: File | null; tags: readonly string[] | undefined; look: ReadLook | null | undefined } {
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
  const lookValue: unknown = Reflect.get(value, 'look');
  const look = lookValue === undefined || lookValue === null ? lookValue : readLookInput(app, UPDATE, lookValue);
  const size: unknown = Reflect.get(value, 'size');
  if (size !== undefined) record.size = readSize(UPDATE, size);
  if (!art && !tags && look === undefined && Object.keys(record).length === 0) throw apiError(UPDATE, 'the change names no name, image, statblockPath, tags, look or size.');
  return { record, art, tags, look };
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
    ...(token.look !== undefined && { look: lookSummary(token.look) }), ...(token.size !== undefined && token.size !== 1 && { size: token.size }),
  })));
}

/**
 * `libraryTokens.create`: a library token as the token creator makes one by default, its art cropped into
 * the ring. A token made from a statblock links it by `statblockPath`, as the statblock import links
 * one; the note is not read or written, so it may come after the token.
 */
export async function createToken(app: App, running: Running, value: unknown): Promise<CreatedToken> {
  const token = readTokenInput(app, value);
  await stillRunning(running, checkLookRing(app, CREATE, token.look));
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
  const converted = await stillRunning(running, convertTokenArt(token.art, true));
  const pictures = new WrittenPictures(app, token.name);
  try {
    const given = token.look && lookWithInput(undefined, token.look, await stillRunning(running, storedPictures(token.look, (source) => pictures.path(source))));
    const look = await stillRunning(running, apiLookWithVellum(app, { name: token.name, before: null, look: given, showRing: ringSwitch(given, true), picture: converted.image, artChanged: true }, pictures.vellums, running));
    // Written under the index lock, which a delete holds too: a collection deleted while the art converted is not made again.
    const asset = await stillRunning(running, assets.runExclusive(async () => {
      await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
      return saveConvertedToken(app, assets, {
        name: token.name, showRing: ringSwitch(look, true), tags: token.tags ? await stillRunning(running, registeredTags(assets, token.collectionId, 'tokens', token.tags)) : [], collection: token.collectionId,
        ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }), ...(look && { look }), ...(token.size !== undefined && { size: token.size }),
      }, converted);
    }));
    assetsChanged(app);
    return Object.freeze({ id: asset.id, imagePath: asset.imagePath });
  } catch (error) {
    await pictures.discard();
    throw error;
  }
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
  const change = readTokenChange(app, value);
  await stillRunning(running, checkLookRing(app, UPDATE, change.look));
  const assets = AssetService.getInstance(app);
  const before = await stillRunning(running, assets.getAssetById(id));
  if (before?.type !== 'token') return null;
  const converted = change.art && await stillRunning(running, convertTokenArt(change.art, true));
  const pictures = new WrittenPictures(app, change.record.name ?? before.name);
  try {
    const path = change.look ? await stillRunning(running, storedPictures(change.look, (source) => pictures.path(source))) : null;
    // Read again under the index lock, which a delete and every other change of the API hold too: the token as it is now.
    const updated = await stillRunning(running, assets.runExclusive(async () => {
      const token = await stillRunning(running, assets.getAssetById(id));
      if (token?.type !== 'token') return null;
      const tags = change.tags && await stillRunning(running, registeredTags(assets, token.collection, 'tokens', change.tags));
      const changed = await updateConvertedToken(app, assets, token, { ...change.record, ...(tags && { tags }) }, converted);
      const before = { look: changed.look, showRing: changed.showRing !== false };
      const given: TokenLook | undefined = change.look === undefined ? changed.look : change.look && path ? lookWithInput(changed.look, change.look, path) : undefined;
      const showRing = change.look === undefined ? before.showRing : ringSwitch(given, changed.showRing);
      const look = await stillRunning(running, apiLookWithVellum(app, { name: changed.name, before, look: given, showRing, picture: changed.imagePath, artChanged: converted !== null }, pictures.vellums, running));
      if (change.look === undefined && look === changed.look) return { changed, look };
      // Through the ring sync, which keeps the switch older versions read true on the token and its placed copies.
      await setLibraryTokenLook(app, changed, look, ringSwitch(look, change.look === null ? true : changed.showRing));
      return { changed, look };
    }));
    if (!updated) {
      await pictures.discard();
      return null;
    }
    // Read against the library as the change left it, once the lock is let go.
    await trashReplacedLookPictures(app, assets, updated.changed, updated.look);
    assetsChanged(app);
    return Object.freeze({ id: updated.changed.id, imagePath: updated.changed.imagePath });
  } catch (error) {
    await pictures.discard();
    throw error;
  }
}
