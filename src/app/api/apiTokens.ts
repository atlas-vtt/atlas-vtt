import { normalizePath, type App } from 'obsidian';
import { isPlayerCharacter } from '../characters/playerCharacters';
import { convertTokenArt } from '../packages/components/asset-manager/token-creator/tokenImages';
import { AssetRegistrationUncertainError } from '../services/assetRegistrationRecovery';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { saveConvertedToken, type TokenRecordChange } from '../services/convertedToken';
import { isRecord } from '../utils/guards';
import { safeRelative } from '../soundLibrary/soundPaths';
import { stillRunning, type Running } from './apiRunning';
import type { CreatedToken, LibraryTokenSummary } from './apiTypes';
import { apiError } from './apiError';
import { assetsChanged, NO_COLLECTION, nonEmpty, readArt, readTags, registeredTags, requireCollection } from './apiLibraryShared';
import { checkLookRing, lookSummary, lookWithInput, readLookInput } from './apiLooks';
import type { LookInput } from './apiLookTypes';
import { ArtAtCall, changeToken, givenLook } from './apiTokenLook';
import { apiLookWithVellum } from './apiVellum';
import { convertWhole, readWholeArt, writeWhole, type WholeInput } from './apiWholeArt';
import { WrittenPictures } from './apiWrittenPictures';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { NEW_TOKEN_LOOK } from '../tokenLooks/newTokenLook';
import { trashReplacedLookPictures } from '../services/tokenLooks/replacedLookPictures';

const CREATE = 'libraryTokens.create';
const UPDATE = 'libraryTokens.update';

/** What a token is to be made of, as Atlas uses it: checked, and the art's bytes copied. */
export interface TokenParts {
  name: string;
  art: File;
  whole?: WholeInput;
  statblockPath?: string;
  tags?: readonly string[];
  look?: LookInput;
  key?: string;
  playerCharacter?: true;
}

/** A note's vault path: inside the vault, ending in `.md` after a name. */
function readStatblockPath(call: string, value: unknown): string {
  const statblockPath = typeof value === 'string' ? safeRelative(normalizePath(value)) : null;
  const fileName = statblockPath?.slice(statblockPath.lastIndexOf('/') + 1).toLowerCase() ?? '';
  if (statblockPath === null || !fileName.endsWith('.md') || fileName === '.md') throw apiError(call, 'statblockPath names no note.');
  return statblockPath;
}

/** The longest key a plugin may give a token. */
const KEY_LENGTH = 200;

function readKey(call: string, value: unknown): { key?: string } {
  if (value === undefined) return {};
  if (typeof value !== 'string' || value === '' || value.length > KEY_LENGTH) throw apiError(call, `key is no text of at most ${KEY_LENGTH} characters.`);
  return { key: value };
}

/** Whether the token is a player character, as `call` was told; undefined where it says nothing. */
function readPlayerCharacter(call: string, value: unknown): boolean | undefined {
  if (value !== undefined && typeof value !== 'boolean') throw apiError(call, 'playerCharacter is no boolean.');
  return value;
}

/** A token handed to `call`; throws, with what is wrong, for one that is none. */
export function readTokenParts(app: App, call: string, value: unknown): TokenParts {
  if (!isRecord(value)) throw apiError(call, 'the token is no object.');
  const name = nonEmpty(Reflect.get(value, 'name'));
  const statblock: unknown = Reflect.get(value, 'statblockPath');
  if (!name) throw apiError(call, 'the token has no name.');
  const image: unknown = Reflect.get(value, 'image');
  const art = readArt(call, image, name);
  const whole = readWholeArt(call, Reflect.get(value, 'whole'), image, name);
  const tags = readTags(call, Reflect.get(value, 'tags'));
  const look: unknown = Reflect.get(value, 'look');
  return {
    name, art, ...(whole && { whole }), ...(tags && { tags }), ...(statblock !== undefined && { statblockPath: readStatblockPath(call, statblock) }),
    ...(look !== undefined && { look: readLookInput(app, call, look) }), ...readKey(call, Reflect.get(value, 'key')),
    ...(readPlayerCharacter(call, Reflect.get(value, 'playerCharacter')) && { playerCharacter: true }),
  };
}

/** The input of `libraryTokens.create` as Atlas uses it; throws, with what is wrong, for one that is no token. */
function readTokenInput(app: App, value: unknown): TokenParts & { collectionId: string } {
  const collectionId = isRecord(value) ? nonEmpty(Reflect.get(value, 'collectionId')) : null;
  if (isRecord(value) && !collectionId) throw apiError(CREATE, NO_COLLECTION);
  return { ...readTokenParts(app, CREATE, value), collectionId: collectionId! };
}

/** A change of `libraryTokens.update` as Atlas uses it: what it changes, at least one thing; throws for input that is no change. */
function readTokenChange(app: App, value: unknown): { record: TokenRecordChange; art: File | null; whole: WholeInput | undefined; tags: readonly string[] | undefined; look: LookInput | null | undefined } {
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
  // Undefined under its key takes the link off the record.
  if (statblock !== undefined) record.statblockPath = statblock === null ? undefined : readStatblockPath(UPDATE, statblock);
  const playerCharacter = readPlayerCharacter(UPDATE, Reflect.get(value, 'playerCharacter'));
  // Stored only as true: undefined under its key takes the mark off the record.
  if (playerCharacter !== undefined) record.playerCharacter = playerCharacter || undefined;
  const art = image === undefined ? null : readArt(UPDATE, image, record.name ?? 'token');
  const whole = readWholeArt(UPDATE, Reflect.get(value, 'whole'), image, record.name ?? 'token');
  const tags = readTags(UPDATE, Reflect.get(value, 'tags'));
  const lookValue: unknown = Reflect.get(value, 'look');
  const look = lookValue === undefined || lookValue === null ? lookValue : readLookInput(app, UPDATE, lookValue);
  if (!art && !tags && look === undefined && Object.keys(record).length === 0) throw apiError(UPDATE, 'the change names no name, image, statblockPath, tags, look or playerCharacter.');
  return { record, art, whole, tags, look };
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
  return Object.freeze(tokens.map((token) => {
    const look = lookSummary(token);
    return Object.freeze({
      id: token.id, name: token.name, imagePath: token.imagePath, tags: Object.freeze(token.tags.map((tag) => names.get(tag) ?? tag)),
      ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }), ...(look && { look }),
      modifiedAt: token.modifiedAt, ...(token.key !== undefined && { key: token.key }), ...(isPlayerCharacter(token) && { playerCharacter: true }),
    });
  }));
}

/**
 * `libraryTokens.create`: a library token as the token creator makes one by default, its art cropped into the ring, the
 * whole of it beside that where it is given. A token made from a statblock links it by `statblockPath`, as the statblock
 * import links one; the note is not read or written, so it may come after the token.
 */
export async function createToken(app: App, running: Running, value: unknown): Promise<CreatedToken> {
  const token = readTokenInput(app, value);
  await stillRunning(running, checkLookRing(app, CREATE, token.look));
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
  const chosen = token.look && lookWithInput(undefined, token.look);
  const showRing = ringSwitch(chosen, true);
  const [converted, whole] = await stillRunning(running, Promise.all([
    convertTokenArt(token.art, true),
    token.whole && convertWhole(app, token.whole, { look: chosen, showRing }),
  ]));
  const pictures = new WrittenPictures(app);
  try {
    const given = whole ? { ...chosen, art: await stillRunning(running, writeWhole(pictures, token.name, whole)) } : chosen;
    const look = await stillRunning(running, apiLookWithVellum(app, { name: token.name, before: null, look: given, showRing, picture: converted.image, artChanged: true }, pictures, running));
    // Written under the index lock, which a delete holds too: a collection deleted while the art converted is not made again.
    const asset = await stillRunning(running, assets.runExclusive(async () => {
      await stillRunning(running, requireCollection('libraryTokens.create', assets, token.collectionId));
      return saveConvertedToken(app, assets, {
        name: token.name, showRing: ringSwitch(look, true), tags: token.tags ? await stillRunning(running, registeredTags(assets, token.collectionId, 'tokens', token.tags)) : [], collection: token.collectionId,
        ...(token.statblockPath !== undefined && { statblockPath: token.statblockPath }), ...(token.key !== undefined && { key: token.key }), ...(token.playerCharacter && { playerCharacter: true }), look: { ...NEW_TOKEN_LOOK, ...look },
      }, converted);
    }));
    assetsChanged(app);
    return Object.freeze({ id: asset.id, imagePath: asset.imagePath });
  } catch (error) {
    // What may have been registered is never taken back.
    if (!(error instanceof AssetRegistrationUncertainError)) await pictures.discard();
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
 * (`changeToken`); new art is converted as `create` converts it. Null for an id that names no token.
 */
export async function updateToken(app: App, running: Running, id: unknown, value: unknown): Promise<CreatedToken | null> {
  if (typeof id !== 'string') throw apiError(UPDATE, 'id is no token id.');
  const change = readTokenChange(app, value);
  await stillRunning(running, checkLookRing(app, UPDATE, change.look));
  const assets = AssetService.getInstance(app);
  const before = await stillRunning(running, assets.getAssetById(id));
  if (before?.type !== 'token') return null;
  const replaces = change.art && await stillRunning(running, ArtAtCall.of(app, before));
  const [converted, whole] = await stillRunning(running, Promise.all([
    change.art && convertTokenArt(change.art, true),
    change.whole && convertWhole(app, change.whole, givenLook(before, change.look)),
  ]));
  // Apart: a vellum the GM's own change outdates is dropped while the whole art still waits for its token.
  const [pictures, vellums] = [new WrittenPictures(app), new WrittenPictures(app)];
  try {
    // Read again under the index lock, which a delete and every other change of the API hold too: the token as it is now.
    const changed = await stillRunning(running, assets.runExclusive(async () => {
      const token = await stillRunning(running, assets.getAssetById(id));
      if (token?.type !== 'token') return null;
      const tags = change.tags && await stillRunning(running, registeredTags(assets, token.collection, 'tokens', change.tags));
      const stored = whole ? await stillRunning(running, writeWhole(pictures, change.record.name ?? token.name, whole)) : null;
      return changeToken(app, running, id, {
        record: { ...change.record, ...(tags && { tags }) }, look: change.look, art: converted && replaces && { converted, whole: stored, replaces },
      }, vellums);
    }));
    if (!changed) return null;
    // Read against the library as the change left it, once the lock is let go.
    await trashReplacedLookPictures(app, assets, changed.before, changed.after.look);
    assetsChanged(app);
    return Object.freeze({ id: changed.after.id, imagePath: changed.after.imagePath });
  } finally {
    // Only what no token names: all of a call that failed, and whole art where the GM gave the token other art meanwhile.
    await pictures.discard();
    await vellums.discard();
  }
}
