import { TFile, type App } from 'obsidian';
import { ensureFolder } from '../plugin/vaultFolders';
import { formatOf } from '../utils/assetFormats';
import { lookPictureName, storedArtExtension, uniqueStoredName } from './assetImageFiles';
import { GLOBAL_ASSETS_DIR } from './assetPaths';
import { AssetRegistrationUncertainError } from './assetRegistrationRecovery';
import type { AssetThumbnailService } from './AssetThumbnailService';
import { sameBytes } from '../utils/sameBytes';
import { inFileTurn } from './fileTurns';

/** Records registered with one save of the asset index: 6,000 tokens saved one by one wrote about 20 GB. */
export const REGISTER_BATCH = 100;

/** Where thumbnails of new art are stored; never throws. */
export type ArtThumbnails = Pick<AssetThumbnailService, 'tryThumbnailForImage'>;

/** Token art or a map (a still, an animated image, a video) for a new asset. */
export interface NewArt {
  /** What the asset is called; the file is named after it. */
  name: string;
  bytes: ArrayBuffer;
  /** The name of the file whose bytes these are, where they were kept as they came. */
  keptName?: string;
  /** The thumbnail rendered along with the art, or null to render one from the stored art. Left out, none is made now and the background pass makes it. */
  thumbnail?: Blob | ArrayBuffer | null;
  /** A picture of a token's look (its whole art, a background), named as one (`lookPictureName`). */
  forLook?: boolean;
}

/** Where art was stored, and its thumbnail where one was made. */
export interface StoredArt {
  imagePath: string;
  thumbnailPath?: string;
}

/**
 * New records and the art written for them, until one save of the index registers them. A save
 * that fails for certain takes the art back; one that may have committed
 * (`AssetRegistrationUncertainError`) keeps it, since the records it saved name those files.
 * Never takes the index lock: callers that write under `runExclusive` call it from inside.
 */
export class ArtBatch<R> {
  private records: R[] = [];
  /** Files written for records not saved yet, and those a failed save could not take back. */
  private readonly unsaved: string[] = [];

  /** Without `thumbnails` no thumbnail is made now. */
  constructor(private readonly app: App, private readonly thumbnails: ArtThumbnails | null) {}

  /** The records waiting for the next save, in the order they were added. */
  get pending(): readonly R[] {
    return this.records;
  }

  /** Whether as many records wait as one save of the index takes. */
  get full(): boolean {
    return this.records.length >= REGISTER_BATCH;
  }

  /** Writes `art` into Atlas' shared assets folder under a unique name, with its thumbnail where it asks for one. */
  async write(art: NewArt): Promise<StoredArt> {
    const extension = storedArtExtension(art.bytes, art.keptName);
    const fileName = art.forLook ? lookPictureName(art.name, extension) : uniqueStoredName(art.name, extension);
    const plannedPath = `${GLOBAL_ASSETS_DIR}/${fileName}`;
    if (art.thumbnail && this.thumbnails) {
      const [imageResult, thumbResult] = await Promise.allSettled([
        writeNamedAssetFile(this.app, fileName, art.bytes),
        this.thumbnails.tryThumbnailForImage(plannedPath, art.thumbnail),
      ]);
      const thumbnailPath = thumbResult.status === 'fulfilled' ? thumbResult.value : undefined;
      if (imageResult.status === 'rejected') {
        if (thumbnailPath) {
          const orphan = this.app.vault.getAbstractFileByPath(thumbnailPath);
          if (orphan instanceof TFile) await this.app.fileManager.trashFile(orphan).catch(() => undefined);
        }
        throw imageResult.reason;
      }
      const imagePath = imageResult.value;
      this.unsaved.push(imagePath);
      if (!thumbnailPath) return { imagePath };
      this.unsaved.push(thumbnailPath);
      return { imagePath, thumbnailPath };
    }
    const imagePath = await writeNamedAssetFile(this.app, fileName, art.bytes);
    this.unsaved.push(imagePath);
    if (art.thumbnail === undefined || !this.thumbnails) return { imagePath };
    const thumbnailPath = await this.thumbnails.tryThumbnailForImage(imagePath, art.thumbnail);
    if (!thumbnailPath) return { imagePath };
    this.unsaved.push(thumbnailPath);
    return { imagePath, thumbnailPath };
  }

  /** A further file written for the records (a statblock note), taken back with their art. */
  hold(path: string): void {
    this.unsaved.push(path);
  }

  /** Stops tracking paths already taken back for a failed or cancelled item. */
  release(paths: readonly string[]): void {
    if (paths.length === 0) return;
    const gone = new Set(paths);
    let write = 0;
    for (let read = 0; read < this.unsaved.length; read++) {
      const path = this.unsaved[read]!;
      if (!gone.has(path)) this.unsaved[write++] = path;
    }
    this.unsaved.length = write;
  }

  /** Adds a record for the art written since. */
  add(record: R): void {
    this.records.push(record);
  }

  /** Saves the pending records with `save`; the error of a failed save reaches the caller. */
  async register<T>(save: (records: readonly R[]) => Promise<T>): Promise<T> {
    const records = this.records;
    this.records = [];
    try {
      const saved = await save(records);
      this.unsaved.length = 0;
      return saved;
    } catch (error) {
      // What may have committed is never taken back, by a later failure on this batch either.
      if (error instanceof AssetRegistrationUncertainError) this.unsaved.length = 0;
      else await this.discard();
      throw error;
    }
  }

  /** Trashes every file written for records not saved, and returns those still in the vault: a file the trash refuses stays, unlinked. */
  async discard(): Promise<string[]> {
    const paths = this.unsaved.splice(0);
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      try { await this.app.fileManager.trashFile(file); } catch { /* Reported below as left. */ }
    }
    const left = paths.filter((path) => this.app.vault.getAbstractFileByPath(path) !== null);
    this.unsaved.push(...left);
    return left;
  }
}

/** Writes `data` as it is into Atlas' shared assets folder under a unique name with `extension`, and returns its path. */
function writeAssetFile(app: App, name: string, data: ArrayBuffer, extension: string): Promise<string> {
  return writeNamedAssetFile(app, uniqueStoredName(name, extension), data);
}

/** Writes a picture of a token's look as `writeAssetFile` writes art, named so a delete knows Atlas made it (`lookPictureName`). */
export function writeLookPicture(app: App, name: string, data: ArrayBuffer, extension: string): Promise<string> {
  return writeNamedAssetFile(app, lookPictureName(name, extension), data);
}

async function writeNamedAssetFile(app: App, fileName: string, data: ArrayBuffer): Promise<string> {
  await ensureFolder(app, GLOBAL_ASSETS_DIR);
  const path = `${GLOBAL_ASSETS_DIR}/${fileName}`;
  await app.vault.createBinary(path, data);
  return path;
}

/** Art that replaces an asset's stored art. */
export interface ReplacingArt extends Required<Pick<NewArt, 'name' | 'bytes' | 'thumbnail'>>, Pick<NewArt, 'keptName'> {
  /** The stored art written over; where it is gone, the art is stored as new art. */
  storedPath: string | undefined;
  /** What the stored art must still hold (null: be gone), or nothing is written and `StoredArtChanged` thrown; left out, whatever it holds is written over. */
  replaces?: ArrayBuffer | null;
}

/** The stored art holds other bytes than the ones that were to be replaced: someone stored other art meanwhile. */
export class StoredArtChanged extends Error {
  constructor(path: string) {
    super(`${path} holds other art by now.`);
    this.name = 'StoredArtChanged';
  }
}

/**
 * Writes `art` over the asset's stored art, with a thumbnail for the path it ends at, then runs
 * `record`, which names both in the asset's record and returns the thumbnail it named before. That
 * one is discarded only after, and only where it is another: a record that failed to save still
 * names it. Art and thumbnail of one file are written in turn (`inFileTurn`): two that replace it at once leave a pair.
 */
export async function replaceStoredArt(
  app: App,
  thumbnails: Pick<AssetThumbnailService, 'tryThumbnailForImage' | 'tryDiscard'>,
  art: ReplacingArt,
  record: (stored: StoredArt) => Promise<string | undefined>,
): Promise<void> {
  const write = async (): Promise<StoredArt> => {
    const imagePath = await overwriteStoredImage(app, art.storedPath, art.bytes, art.keptName, art.replaces)
      ?? await writeAssetFile(app, art.name, art.bytes, storedArtExtension(art.bytes, art.keptName));
    const thumbnailPath = await thumbnails.tryThumbnailForImage(imagePath, art.thumbnail);
    return { imagePath, ...(thumbnailPath && { thumbnailPath }) };
  };
  const stored = await (art.storedPath === undefined ? write() : inFileTurn(art.storedPath, write));
  const { thumbnailPath } = stored;
  const previous = await record(stored);
  if (previous && previous !== thumbnailPath) await thumbnails.tryDiscard(previous);
}

/** The largest stored art whose old bytes are kept to be put back: above it (a video map) they would double what the edit holds in memory. */
const RESTORED_BYTES = 64 * 1024 * 1024;

/**
 * Writes an edited token's or map's new image over its stored one and returns the path, or
 * null when it has no image in the vault. A new file would leave the old one in the
 * collection's tokens folder, where the vault check adopts it as a second token;
 * overwriting also updates the token wherever it is placed. A file whose extension does not
 * name the new art's format (a still replaced by a video) is renamed after the write, which
 * references follow like any rename. Never before it: a placed token follows the rename at once
 * and opens the file by its new name, which must not hold the old bytes then. A rename that
 * fails puts the old bytes back, so the old name never keeps art its extension does not name.
 * `keptName` is the name of the file whose bytes `data` are, where they were kept as they came.
 * `replaces` are the bytes the file must still hold (`ReplacingArt`).
 */
export async function overwriteStoredImage(app: App, imagePath: string | undefined, data: ArrayBuffer, keptName?: string, replaces?: ArrayBuffer | null): Promise<string | null> {
  const file = imagePath ? app.vault.getAbstractFileByPath(imagePath) : null;
  if (!(file instanceof TFile)) return null;
  // Read before the first wait: a rename changes the path of this very handle.
  const from = file.path;
  const extension = storedArtExtension(data, keptName);
  const renames = !sameExtension(file.extension, extension);
  const before = replaces !== undefined || (renames && file.stat.size <= RESTORED_BYTES) ? await app.vault.readBinary(file) : null;
  // Obsidian compares and writes in one step only for text: nothing is waited for between this and the write.
  if (replaces !== undefined && !(replaces && before && sameBytes(new Uint8Array(before), new Uint8Array(replaces)))) throw new StoredArtChanged(from);
  await app.vault.modifyBinary(file, data);
  if (!renames) return from;
  const stem = from.slice(0, from.length - file.extension.length - 1);
  const path = app.vault.getAbstractFileByPath(`${stem}.${extension}`) ? `${stem}_${Date.now()}.${extension}` : `${stem}.${extension}`;
  try {
    await app.fileManager.renameFile(file, path);
  } catch (error) {
    const unmoved = app.vault.getAbstractFileByPath(from);
    if (!(unmoved instanceof TFile)) {
      if (!(app.vault.getAbstractFileByPath(path) instanceof TFile)) throw error;
      // The rename moved the file and failed after it, while it updated links: the art is stored.
      console.error(`[TokenCreator] ${from} was renamed to ${path}, but not everything that names it could follow:`, error);
      return path;
    }
    try {
      if (before) await app.vault.modifyBinary(unmoved, before);
    } catch { /* The rename's error is the one to report. */ }
    throw error;
  }
  return path;
}

/** Whether `existing` names the same format as `wanted`: `jpeg` a JPEG, `m4v` an MP4. */
function sameExtension(existing: string, wanted: string): boolean {
  const format = formatOf(existing);
  return format !== undefined && format.mime === formatOf(wanted)?.mime;
}
