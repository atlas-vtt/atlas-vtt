import type { App } from 'obsidian';
import type { Asset, AssetMetadata } from '../AssetService';
import { LibraryFileMemo } from './libraryFiles';
import type { IndexSnapshot } from './indexSnapshot';
import { readLibraryChanges } from './libraryReader';
import { mergeLibraryChanges, type LibraryMergeResult } from './mergeLibraryChanges';
import { LibraryWriter, type SaveKind } from './libraryWriter';
import { LIBRARY_FILE_FORMAT } from './collectionFile';
import { assetKey, collectionIdentity, COPY_SETTLE_MS, copyKey, emptyLibraryState, libraryClock, type LibraryState } from './libraryState';
import { hashText } from '../../utils/hashing';
import { collectionFilePath, LEGACY_INDEX_FILE, recordFilePath } from './libraryPaths';
import { trashVaultItem } from '../../utils/trashVaultItem';
import { RECORD_FORMAT, serializeRecord } from './recordFile';
import { isRecoveredId } from '../vault-sync/recoveredIds';
import { LibraryFilesError } from './saveFailures';
import { showNotice } from '../../ui/notice';
import { t } from '../../i18n';

/** Local-storage key recording that this device keeps its library in vault files. Per device on purpose: every device migrates its own index. */
const MIGRATED_KEY = 'atlas-vtt:library-files';


/**
 * Keeps the library's vault files and the index, this device's cache of them,
 * in step: reads the files that changed, writes the records that changed, and
 * keeps the device-local bookkeeping (stamps of known files, derived records).
 */
export class LibrarySync {
  private state: LibraryState = emptyLibraryState();
  private readonly writer: LibraryWriter;
  /** The files the last save asked for, so the next works out only those of records that changed. */
  private memo = new LibraryFileMemo();
  /** Whether the files have been read once; until then nothing is written, so no file is written from an index older than the vault. */
  private filesRead = false;
  /** Whether the last save wrote every library file it owed. */
  private filesWritten = false;
  /** Whether the GM was told that a save Atlas made by itself could not write library files; once until a save writes them all. */
  private toldUnwritten = false;
  /** When this device first saw each file that looks like a copy and is not taken in yet. */
  private readonly copySince = new Map<string, number>();

  constructor(private readonly app: App) {
    this.writer = new LibraryWriter(app, () => this.state);
  }

  /** The bookkeeping stored with the index, which keeps the two consistent wherever the index comes from. */
  get bookkeeping(): LibraryState {
    return this.state;
  }

  /** Takes the bookkeeping stored with a loaded index. */
  restore(state: LibraryState): void {
    this.state = state;
    this.memo = new LibraryFileMemo();
  }

  /**
   * The index was salvaged from a cut one, whose bookkeeping went with the cut: until the files are next read, nothing
   * tells a file this device wrote from a newer one, so there the later edit wins, as before a device migrated.
   */
  private stampsLost = false;

  forgetStamps(): void {
    this.stampsLost = true;
  }

  /** Whether this device has written its library to vault files. */
  get migrated(): boolean {
    return this.app.loadLocalStorage(MIGRATED_KEY) === true;
  }

  /**
   * Whether the files were read and no save since wrote all it owed: the first write brings them in line
   * with the index (on the first start, it migrates), and a file a save could not write waits for the next.
   */
  get owesWrite(): boolean {
    return this.filesRead && !this.filesWritten;
  }

  /**
   * Throws `error`, the failure of a save Atlas made by itself (a vault check's closing save), which
   * no caller shows: one that could not write library files tells the GM, once until a save writes them all.
   */
  failedByItself(error: unknown): never {
    if (error instanceof LibraryFilesError && !this.toldUnwritten) {
      this.toldUnwritten = true;
      showNotice(t('index.filesUnsaved', { path: error.paths[0] ?? '' }), 0);
    }
    throw error;
  }

  /** Reads the library files that changed and takes them into `metadata`. */
  async read(metadata: AssetMetadata): Promise<LibraryMergeResult> {
    const changes = await readLibraryChanges(this.app, this.state, RECORD_FORMAT, LIBRARY_FILE_FORMAT);
    const now = libraryClock.now();
    let retryAt: number | null = null;
    const settledCopy = (path: string): boolean => {
      const since = this.copySince.get(path) ?? now;
      this.copySince.set(path, since);
      if (now - since >= COPY_SETTLE_MS) return true;
      retryAt = Math.min(retryAt ?? Infinity, since + COPY_SETTLE_MS);
      return false;
    };
    const result = mergeLibraryChanges(metadata, this.state, changes, this.migrated && !this.stampsLost, {
      hasCollectionFile: (id) => this.app.vault.getFileByPath(collectionFilePath(id)) !== null,
      settledCopy,
    });
    result.retryAt = retryAt;
    this.stampsLost = false;
    for (const path of this.copySince.keys()) if (this.state.files[path] || !this.app.vault.getFileByPath(path)) this.copySince.delete(path);
    this.filesRead = true;
    if (result.duplicates.length > 0) {
      console.warn('[Atlas library] These files hold a record another file already holds (copies a sync tool made on a conflict) and were left alone:', result.duplicates);
    }
    if (Object.keys(metadata.assets).length > 50) void this.memo.warm(metadata);
    return result;
  }

  /** The assets of an index, to tell after an automatic step which records it adopted. */
  assetIds(metadata: AssetMetadata): Set<string> {
    return new Set(Object.keys(metadata.assets));
  }

  /**
   * After a step Atlas took by itself (loading, a vault check): records it
   * adopted from files no record owned (recovered ids, the same on every
   * device) stay unwritten until the user changes them, as do records an
   * earlier version adopted and nobody changed. Only what adoption made counts,
   * so nothing the user made meanwhile is held back. Collections and the library
   * are recognised by their content (`DesiredFile.derivable`).
   */
  markDerived(metadata: AssetMetadata, before: ReadonlySet<string>): void {
    const migrated = this.migrated;
    const fromFiles = new Set(Object.values(this.state.files).map((stamp) => stamp.key));
    const present = new Set(Object.values(metadata.collections).map((collection) => collectionIdentity(collection.uid)));
    for (const asset of Object.values(metadata.assets)) {
      const identity = assetKey(asset.id);
      present.add(identity);
      if (this.state.derived[identity] !== undefined || !isRecoveredId(asset.id) || fromFiles.has(identity) || fromFiles.has(copyKey(asset.id))) continue;
      if (this.app.vault.getFileByPath(recordFilePath(asset))) continue;
      const adoptedNow = !before.has(asset.id);
      const untouchedFromBefore = !migrated && asset.modifiedAt === asset.createdAt;
      if (adoptedNow || untouchedFromBefore) this.state.derived[identity] = hashText(serializeRecord(asset));
    }
    for (const identity of Object.keys(this.state.derived)) if (!present.has(identity)) delete this.state.derived[identity];
  }

  /**
   * Writes what changed to the library files, once they have been read, and the cache with them
   * (`LibraryWriter.write`). The first full write migrates this device.
   */
  async persist(snapshot: IndexSnapshot, writeCache: (state: LibraryState) => Promise<void>, kind: SaveKind): Promise<void> {
    if (!this.filesRead) return writeCache(this.state);
    this.filesWritten = false;
    await this.writer.write(this.memo.files(snapshot), writeCache, kind);
    this.filesWritten = true;
    this.toldUnwritten = false;
    if (this.migrated) return;
    this.app.saveLocalStorage(MIGRATED_KEY, true);
    await this.retireLegacyIndex();
  }

  /** The visible index of older versions is frozen once the library is in its files; left in place, it would bring deleted records back on a new device. */
  private async retireLegacyIndex(): Promise<void> {
    const legacy = this.app.vault.getFileByPath(LEGACY_INDEX_FILE);
    if (!legacy) return;
    try {
      await trashVaultItem(this.app, legacy);
    } catch (error) {
      console.error('[Atlas library] Could not remove the old visible index:', error);
    }
  }

  /** Whether the record file of each of `assets` is in the vault, written by this device; until the files were read once, none is written and none is owed. */
  wroteRecordsOf(assets: readonly Asset[]): boolean {
    return !this.filesRead || assets.every((asset) => {
      const path = recordFilePath(asset);
      return this.hasRecordFile(asset.id, path) && this.app.vault.getFileByPath(path) !== null;
    });
  }

  /** Whether the record of `id` has a file this device read or wrote, so its art or map missing for now does not remove it. */
  hasRecordFile(id: string, path: string): boolean {
    return this.state.files[path]?.key === assetKey(id);
  }
}
