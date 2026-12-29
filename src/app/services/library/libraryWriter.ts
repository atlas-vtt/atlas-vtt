import { TFile, type App } from 'obsidian';
import { createKept, processKept } from '../../plugin/cutWrites';
import { ensureFolder } from '../../plugin/vaultFolders';
import { trashVaultItems } from '../../utils/trashVaultItem';
import { parentPath } from '../../utils/pathUtils';
import type { DesiredFile } from './libraryFiles';
import { assetKey, idOfKey, type FileStamp, type LibraryState } from './libraryState';
import { hashText } from '../../utils/hashing';
import { inPool } from '../../utils/inPool';
import { LibraryFilesError } from './saveFailures';

const stampOf = (file: TFile, key: string, hash: string): FileStamp => ({ key, hash, mtime: file.stat.mtime, size: file.stat.size });

/** New record files written side by side within one save. */
const WRITE_CONCURRENCY = 8;

/** `undoable`: a save its caller puts back when it fails, with a save of kind `undo`. */
export type SaveKind = 'save' | 'undoable' | 'undo';

/** A file a save trashes; one that stays counts as a failure of the save when `reported`. */
interface Trashed {
  path: string;
  reported: boolean;
}

/** What a save takes away: files it trashes, and the stamps of files no longer there or no longer as Atlas wrote them. */
interface Leaving {
  trash: Trashed[];
  forget: string[];
}

const NOTHING_LEAVES: Leaving = { trash: [], forget: [] };

/**
 * Brings the library files in line with the index, writing only what changed
 * since this device last read or wrote each file:
 * - a record Atlas worked out by itself and the user never changed stays unwritten;
 * - a file that vanished since it was last seen is left to the vault check, which
 *   decides whether it was deleted or moved elsewhere; it is never written back;
 * - a record whose file moved (its collection changed) is renamed, so sync tools see a move;
 * - files of records that left the index are trashed, the copies a sync tool left of them too.
 * A file that fails is tried again on the next save; the others are still
 * written, and the failure is reported once all were tried.
 */
export class LibraryWriter {
  constructor(private readonly app: App, private readonly stateOf: () => LibraryState) {}

  private get state(): LibraryState {
    return this.stateOf();
  }

  /**
   * Writes the files, then the cache as it is once the files that leave are gone (`writeCache`),
   * and only then trashes them: a save whose cache fails trashes nothing, since an undoable one is
   * put back and a file it had trashed would come back as a new file, its copy left in the trash.
   * The cache never names a file the save took away, so one put back from the trash is new to the
   * next start; a file that could not be trashed is named again. Putting back (`undo`) trashes
   * before the cache: what it takes away is what the failed save made, which a cache that cannot
   * be written either never named.
   */
  async write(desired: readonly DesiredFile[], writeCache: (state: LibraryState) => Promise<void>, kind: SaveKind): Promise<void> {
    const failures = await this.writeChanged(desired);
    if (kind === 'undo') {
      failures.push(...reported(await this.carryOut(await this.leaving(desired))));
      await this.cache(writeCache, this.state, failures);
    } else {
      // An undoable save whose file failed is put back: what it trashed would come back as new files, their copies left in the trash.
      const leaving = kind === 'undoable' && failures.length > 0 ? NOTHING_LEAVES : await this.leaving(desired);
      await this.cache(writeCache, this.without(leaving), failures);
      const stayed = await this.carryOut(leaving);
      failures.push(...reported(stayed));
      if (stayed.length > 0) await this.cache(writeCache, this.state, failures);
    }
    if (failures.length > 0) throw new LibraryFilesError(failures);
  }

  /** Writes the cache; when it fails after library files did, the save fails on those. */
  private async cache(writeCache: (state: LibraryState) => Promise<void>, state: LibraryState, failures: readonly string[]): Promise<void> {
    try {
      await writeCache(state);
    } catch (error) {
      if (failures.length === 0) throw error;
      throw new LibraryFilesError(failures, error);
    }
  }

  /** The bookkeeping without the files that leave. */
  private without({ trash, forget }: Leaving): LibraryState {
    if (trash.length === 0 && forget.length === 0) return this.state;
    const files = { ...this.state.files };
    for (const path of [...forget, ...trash.map((file) => file.path)]) delete files[path];
    return { files, derived: this.state.derived };
  }

  /** Writes what changed; returns the paths that could not be written. */
  private async writeChanged(desired: readonly DesiredFile[]): Promise<string[]> {
    const pathsByKey = new Map<string, string>();
    for (const [path, stamp] of Object.entries(this.state.files)) pathsByKey.set(stamp.key, path);
    const failures: string[] = [];
    const write = async (file: DesiredFile): Promise<void> => {
      try {
        await this.writeOne(file, pathsByKey.get(file.key));
      } catch (error) {
        console.error(`[Atlas library] Could not write ${file.path}:`, error);
        failures.push(file.path);
      }
    };
    // A file for a record that has none yet stands in no other's way; a record's move, or what is written over, keeps its turn.
    const isNew = (file: DesiredFile): boolean => !pathsByKey.has(file.key) && this.app.vault.getAbstractFileByPath(file.path) === null;
    const added = new Set(desired.filter(isNew));
    for (const file of desired) if (!added.has(file)) await write(file);
    await inPool([...added], WRITE_CONCURRENCY, write);
    return failures;
  }

  /** Works out which files of records that left go, and which stamps are of files no longer there. */
  private async leaving(desired: readonly DesiredFile[]): Promise<Leaving> {
    const desiredKeys = new Set(desired.map((file) => file.key));
    const desiredPaths = new Set(desired.map((file) => file.path));
    const leaving: Leaving = { trash: [], forget: [] };
    for (const [path, stamp] of Object.entries(this.state.files)) {
      if (desiredPaths.has(path) || stamp.readOnly) continue;
      const copied = idOfKey(stamp.key, 'copy');
      // A copied file a record of its own replaced (a token's, whose record file is named for its id) goes once that record is written.
      if (copied !== null && desiredKeys.has(assetKey(copied)) && this.writtenElsewhere(assetKey(copied), path)) {
        if (await this.isUnchanged(path, stamp)) leaving.trash.push({ path, reported: false });
        continue;
      }
      // A duplicate goes with its record once the record left the index, or it would come back on every device that reads it.
      const duplicated = idOfKey(stamp.key, 'duplicate');
      if (duplicated !== null && !desiredKeys.has(assetKey(duplicated))) {
        if (await this.isUnchanged(path, stamp)) leaving.trash.push({ path, reported: true });
        continue;
      }
      const removable = idOfKey(stamp.key, 'asset') !== null || idOfKey(stamp.key, 'collection') !== null;
      if (!removable) continue;
      if (desiredKeys.has(stamp.key)) {
        // A record that now lives elsewhere leaves its old file once it was written there, and only while that file is still the copy Atlas wrote.
        if (!this.writtenElsewhere(stamp.key, path)) continue;
        if (!(await this.isUnchanged(path, stamp))) {
          leaving.forget.push(path);
          continue;
        }
      }
      if (this.app.vault.getFileByPath(path)) leaving.trash.push({ path, reported: true });
      else leaving.forget.push(path);
    }
    return leaving;
  }

  /** Whether `desired` is to be written now; a record that differs from what this device worked out by itself is no longer kept as that. */
  private due(desired: DesiredFile): boolean {
    const { hash } = desired;
    if (this.state.derived[desired.identity] === hash) return false;
    delete this.state.derived[desired.identity];

    const stamp = this.state.files[desired.path];
    // Worked out by itself, it is never written where there is no file, nor over a file this device has not taken in (a copy waiting to be one).
    if (desired.derivable && !stamp) return false;
    if (stamp?.readOnly || stamp?.hash === hash) return false;
    return !stamp || this.app.vault.getFileByPath(desired.path) !== null;
  }

  /** Forgets and trashes what leaves, in bounded parallel; returns the files that stayed. */
  private async carryOut({ trash, forget }: Leaving): Promise<Trashed[]> {
    for (const path of forget) delete this.state.files[path];
    const files: TFile[] = [];
    for (const { path } of trash) {
      const file = this.app.vault.getFileByPath(path);
      if (file) files.push(file);
      else delete this.state.files[path];
    }
    const failed = new Set<string>();
    await trashVaultItems(this.app, files, (file, error) => {
      if (error) {
        console.error(`[Atlas library] Could not remove ${file.path}:`, error);
        failed.add(file.path);
      } else {
        delete this.state.files[file.path];
      }
    });
    return trash.filter(({ path }) => failed.has(path));
  }

  private writtenElsewhere(key: string, path: string): boolean {
    return Object.entries(this.state.files).some(([other, entry]) => other !== path && entry.key === key);
  }

  private async isUnchanged(path: string, stamp: FileStamp): Promise<boolean> {
    const file = this.app.vault.getFileByPath(path);
    return file !== null && hashText(await this.app.vault.read(file)) === stamp.hash;
  }

  private async writeOne(desired: DesiredFile, previousPath: string | undefined): Promise<void> {
    // Asked in its turn, not before the others are written: a sync tool may delete a record meanwhile.
    if (!this.due(desired)) return;
    const { hash } = desired;
    let file = this.app.vault.getFileByPath(desired.path);
    if (!file && previousPath && previousPath !== desired.path) file = await this.moveFrom(previousPath, desired.path);
    if (desired.payloadUnread && file) return;

    if (file) {
      if (hashText(await this.app.vault.read(file)) !== hash) await processKept(this.app, file, () => desired.content());
    } else {
      await ensureFolder(this.app, parentPath(desired.path));
      file = await createKept(this.app, desired.path, desired.content());
    }
    this.state.files[desired.path] = stampOf(file, desired.key, hash);
  }

  /** Moves a record's file from where it was to where it now belongs; null when it is no longer there. */
  private async moveFrom(from: string, to: string): Promise<TFile | null> {
    const previous = this.app.vault.getFileByPath(from);
    if (!previous || this.state.files[from]?.readOnly) return null;
    await ensureFolder(this.app, parentPath(to));
    await this.app.fileManager.renameFile(previous, to);
    delete this.state.files[from];
    const moved = this.app.vault.getAbstractFileByPath(to);
    return moved instanceof TFile ? moved : null;
  }
}

const reported = (stayed: readonly Trashed[]): string[] => stayed.filter((file) => file.reported).map((file) => file.path);
