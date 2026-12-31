import type { App } from 'obsidian';
import type { ProcessedImage } from '../imageProcessing/imageProcessing';
import { isRecord } from '../utils/guards';
import { sameBytes } from '../utils/sameBytes';
import type { AssetService, AssetUpdates, TokenAsset } from './AssetService';
import { AssetThumbnailService } from './AssetThumbnailService';
import { GLOBAL_ASSETS_DIR } from './assetPaths';
import { inFileTurn } from './fileTurns';
import { sameJson } from './library/mergeShared';
import { ArtBatch, replaceStoredArt, StoredArtChanged, type StoredArt } from './storedArt';

/** A library token whose art is converted already (`convertTokenArt`); the art's paths come from writing it. */
export type ConvertedTokenRecord = Omit<TokenAsset, 'id' | 'createdAt' | 'modifiedAt' | 'type' | 'imagePath' | 'thumbnailPath'>;

/** Writes the converted art and its thumbnail and registers the token, as one `ArtBatch`. */
export async function saveConvertedToken(app: App, assets: AssetService, token: ConvertedTokenRecord, converted: ProcessedImage): Promise<TokenAsset> {
  const batch = new ArtBatch<never>(app, AssetThumbnailService.getInstance(app, assets));
  const art = await batch.write({ name: token.name, bytes: await converted.image.arrayBuffer(), thumbnail: converted.thumbnail });
  return batch.register(() => assets.addTokenAsset({ ...token, imagePath: art.imagePath, ...(art.thumbnailPath && { thumbnailPath: art.thumbnailPath }) }));
}

/** A change of a token's record beside its art: an explicit `undefined` takes a field away. */
export type TokenRecordChange = { [K in 'name' | 'statblockPath' | 'tags' | 'look' | 'showRing' | 'playerCharacter']?: TokenAsset[K] | undefined };

/** The token is not as its change was worked out for any more. */
class TokenChangedMeanwhile extends Error {}

/** The bytes of the vault file at `path`; null where there is none. */
export async function bytesAt(app: App, path: string | undefined): Promise<ArrayBuffer | null> {
  const file = path === undefined ? null : app.vault.getFileByPath(path);
  return file && app.vault.readBinary(file);
}

/** The fields of `now` that hold what `update` gave them, with their values `before` it; of a look, its parts one by one. */
function takenBack(now: Readonly<Record<string, unknown>>, update: Readonly<Record<string, unknown>>, before: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const back: Record<string, unknown> = {};
  for (const [key, given] of Object.entries(update)) {
    if (sameJson(before[key], given)) continue;
    if (sameJson(now[key], given)) back[key] = before[key];
    else if (key === 'look' && isRecord(now[key])) {
      const [look, had] = [now[key], isRecord(before[key]) ? before[key] : {}];
      const gone = Object.fromEntries(Object.keys(had).map((part) => [part, undefined]));
      const parts = takenBack(look, { ...gone, ...(isRecord(given) && given) }, had);
      if (Object.keys(parts).length === 0) continue;
      const left = Object.entries({ ...look, ...parts }).filter(([, value]) => value !== undefined);
      back[key] = left.length > 0 ? Object.fromEntries(left) : undefined;
    }
  }
  return back;
}

/** The files a token's art was in before new art was written over it. */
interface ArtBefore {
  readonly path: string | undefined;
  readonly image: ArrayBuffer | null;
  readonly thumbnail: ArrayBuffer | null;
}

/** Takes art back that was written for a record that could not be stored: the art before it lies under its old name again. */
async function putArtBack(app: App, thumbnails: AssetThumbnailService, token: TokenAsset, before: ArtBefore, written: { readonly stored: StoredArt; readonly bytes: ArrayBuffer }): Promise<void> {
  const { imagePath, thumbnailPath } = written.stored;
  const file = app.vault.getFileByPath(imagePath);
  // Art someone stored over it since is theirs, and so is its thumbnail.
  if (!file || !sameBytes(new Uint8Array(await app.vault.readBinary(file)), new Uint8Array(written.bytes))) return;
  if (before.path !== undefined && before.image) {
    await app.vault.modifyBinary(file, before.image);
    if (file.path !== before.path) await app.fileManager.renameFile(file, before.path);
  } else {
    await app.fileManager.trashFile(file);
  }
  if (thumbnailPath === undefined) return;
  const thumbnail = thumbnailPath === token.thumbnailPath && before.thumbnail ? app.vault.getFileByPath(thumbnailPath) : null;
  if (thumbnail && before.thumbnail) await app.vault.modifyBinary(thumbnail, before.thumbnail);
  else await thumbnails.tryDiscard(thumbnailPath);
}

/** Converted art for a token, and the bytes of the picture it replaces (null: its file was gone). */
export interface ReplacingToken {
  readonly converted: ProcessedImage;
  readonly replaces: ArrayBuffer | null;
}

/**
 * Changes a library token in place, keeping its id, with `art` as its new art written over
 * its art file as the token editor writes it (`replaceStoredArt`), so placed tokens and notes that
 * name the file show the new art. Art outside Atlas's assets folder is the user's own picture and
 * is never written over: the new art goes to a file of its own.
 *
 * One step: where the record cannot be stored, the token has its art and its record as before. Null, changing nothing,
 * where the token is not as the change was worked out for (`isCurrent`, asked right before the record is stored), or its
 * file holds other art than `art` replaces.
 */
export async function updateConvertedToken(app: App, assets: AssetService, token: TokenAsset, change: TokenRecordChange, art: ReplacingToken | null, isCurrent: () => boolean): Promise<TokenAsset | null> {
  const record = async (update: AssetUpdates): Promise<void> => {
    if (!isCurrent()) throw new TokenChangedMeanwhile();
    try {
      await assets.updateAsset(token.id, update);
    } catch (error) {
      // The index in memory has the change by then, though its save failed; a field another changed since is theirs.
      const now = await assets.getAssetById(token.id);
      const before = now ? takenBack({ ...now }, { ...update }, { ...token }) : {};
      if (Object.keys(before).length > 0) await assets.updateAsset(token.id, before).catch((undo: unknown) => console.error('[Atlas] Could not save a token as it was before a change that failed:', undo));
      throw error;
    }
  };
  try {
    if (art) await storeWithArt(app, assets, token, change, art, record);
    else await record(change);
  } catch (error) {
    if (error instanceof TokenChangedMeanwhile || error instanceof StoredArtChanged) return null;
    throw error;
  }
  const updated = await assets.getAssetById(token.id);
  if (updated?.type !== 'token') throw new Error(`The token ${token.id} went while it was changed.`);
  return updated;
}

async function storeWithArt(app: App, assets: AssetService, token: TokenAsset, change: TokenRecordChange, { converted, replaces }: ReplacingToken, record: (update: AssetUpdates) => Promise<void>): Promise<void> {
  const thumbnails = AssetThumbnailService.getInstance(app, assets);
  const storedPath = token.imagePath.startsWith(`${GLOBAL_ASSETS_DIR}/`) ? token.imagePath : undefined;
  const bytes = await converted.image.arrayBuffer();
  const before: ArtBefore = { path: storedPath, image: storedPath === undefined ? null : replaces, thumbnail: await bytesAt(app, token.thumbnailPath) };
  const written: { stored?: StoredArt } = {};
  try {
    await replaceStoredArt(app, thumbnails, { storedPath, replaces, name: change.name ?? token.name, bytes, thumbnail: converted.thumbnail }, async (stored) => {
      written.stored = stored;
      await record({ ...change, imagePath: stored.imagePath, thumbnailPath: stored.thumbnailPath });
      return token.thumbnailPath;
    });
  } catch (error) {
    const { stored } = written;
    if (stored) await inFileTurn(storedPath ?? stored.imagePath, () => putArtBack(app, thumbnails, token, before, { stored, bytes })).catch((undo: unknown) => console.error('[Atlas] Could not put a token\'s art back after a change that failed:', undo));
    throw error;
  }
}
