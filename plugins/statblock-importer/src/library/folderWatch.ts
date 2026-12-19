import { sameStamp, type FileStamp } from './knownPdfs';
import { folderOf, isPassedOver, isWithin, movedPath, passedOverAlike, type FolderWatchData, type PassedOver } from './watchedFolders';
import type { WatchChange, WatchVault } from './watchVault';

/** A PDF copied in arrives as many writes: it is read once it has gone this long without one, and is the same size. */
export const SETTLE_MS = 1500;

/** What came of adding a PDF of a watched folder: a book, one the library held already, or none. */
export type WatchedAdd = 'added' | 'held' | 'none';

export interface FolderWatchDeps {
  readonly vault: WatchVault;
  readonly watch: {
    readonly getSnapshot: () => FolderWatchData;
    readonly subscribe: (listener: () => void) => () => void;
    readonly followMove: (from: string, to: string) => void;
    readonly passOver: (stamp: PassedOver) => void;
    readonly gone: (path: string) => void;
  };
  /** The vault paths where a book's PDF lies now, or last lay as far as the library knows. */
  readonly knownPaths: () => ReadonlySet<string>;
  /** Adds the PDF at `path` as a book of `collectionId` (`null`: Atlas's default); the watch asks for one at a time. */
  readonly add: (path: string, collectionId: string | null) => Promise<WatchedAdd>;
  /** Calls `listener` with the vault path of each book's PDF the user forgets, and the book's hash. */
  readonly onForget: (listener: (path: string, sha256: string) => void) => () => void;
}

/**
 * Adds the PDFs of the watched folders as books: every one a folder holds that is no book yet when the watch starts and
 * when the folder is linked, and every one put there later, from Obsidian, the file manager or a sync tool. A file is
 * read once it has settled; only the watched folders are walked, and a path where a book's PDF lies is never read. A
 * file the watch passed over (a book the user forgot, a PDF that could not be opened) is not added again while it is
 * unchanged; a forgotten book's PDF while its content is the book's. A PDF that leaves goes missing as any book's does (`PdfPlaces`): its book stays, and so does every book
 * of a folder watched no more.
 */
export class FolderWatch {
  private readonly settling = new Map<string, { readonly stamp: FileStamp; readonly timer: number }>();
  /** Paths handed to `add` and not answered yet. */
  private readonly adding = new Set<string>();
  private folders: readonly string[] = [];
  private offs: (() => void)[] = [];

  constructor(private readonly deps: FolderWatchDeps) {}

  /**
   * Looks into every watched folder, each PDF read once it has settled (a copy may be under way as Obsidian starts), and
   * follows the vault and the folders linked from now on, whose PDFs are read at once; what it returns stops.
   */
  start(): () => void {
    this.offs = [this.deps.vault.onChange((change) => this.changed(change)), this.deps.watch.subscribe(() => this.linked(false)), this.deps.onForget((path, sha256) => this.forgotten(path, sha256))];
    this.folders = [];
    this.linked(true);
    return () => this.stop();
  }

  private stop(): void {
    for (const off of this.offs) off();
    this.offs = [];
    for (const { timer } of this.settling.values()) window.clearTimeout(timer);
    this.settling.clear();
  }

  /** A folder linked since the last look is looked into; what settles in a folder no longer watched is dropped. */
  private linked(settle: boolean): void {
    const folders = this.deps.watch.getSnapshot().folders.map((folder) => folder.path);
    const added = folders.filter((path) => !this.folders.includes(path));
    this.folders = folders;
    for (const [path, { timer }] of this.settling) {
      if (folders.some((folder) => isWithin(path, folder))) continue;
      window.clearTimeout(timer);
      this.settling.delete(path);
    }
    if (added.length === 0) return;
    const known = this.deps.knownPaths();
    for (const folder of added) {
      for (const stamp of this.deps.vault.pdfsIn(folder)) {
        if (!this.wanted(stamp, known)) continue;
        if (settle) this.settle(stamp.path);
        else void this.addNow(stamp.path);
      }
    }
  }

  private changed(change: WatchChange): void {
    if (change.kind === 'removed') {
      this.deps.watch.gone(change.path);
      return;
    }
    if (change.kind === 'written') {
      this.settle(change.path);
      return;
    }
    // A watched folder moved is the same folder: followed before the settings tell of it, so it is not looked into anew.
    const watched = this.inWatched(change.from) || this.folders.some((folder) => isWithin(folder, change.from));
    this.folders = this.folders.map((folder) => movedPath(folder, change.from, change.to));
    this.deps.watch.followMove(change.from, change.to);
    if (!change.folder) this.settle(change.to);
    // A folder moved into a watched one from outside brings its PDFs; those of a watched folder moved are its books' still.
    else if (!watched && this.inWatched(change.to)) for (const stamp of this.deps.vault.pdfsIn(change.to)) this.settle(stamp.path);
  }

  /**
   * The user forgot the book whose PDF lies at `path`: a PDF of a watched folder is not added again while its content is
   * the book's, though the file is written to (a sync tool, a backup, `touch`).
   */
  private forgotten(path: string, sha256: string): void {
    const stamp = this.inWatched(path) ? this.deps.vault.stamp(path) : null;
    if (stamp) this.deps.watch.passOver({ ...stamp, sha256 });
  }

  /** Whether the file is the one passed over at its path though written to since: of its size and hash. Such a file is passed over as it is now. */
  private async sameAsPassedOver(stamp: FileStamp): Promise<boolean> {
    const was = passedOverAlike(this.deps.watch.getSnapshot(), stamp);
    if (!was || (await this.deps.vault.sha256(stamp.path)) !== was.sha256) return false;
    this.deps.watch.passOver({ ...stamp, sha256: was.sha256 });
    return true;
  }

  /** Reads the PDF once it has gone `SETTLE_MS` without a write and is as it was at the last one. */
  private settle(path: string): void {
    if (!this.inWatched(path)) return;
    const stamp = this.deps.vault.stamp(path);
    const waiting = this.settling.get(path);
    if (waiting) window.clearTimeout(waiting.timer);
    if (!stamp) {
      this.settling.delete(path);
      return;
    }
    const timer = window.setTimeout(() => {
      this.settling.delete(path);
      const now = this.deps.vault.stamp(path);
      if (!now) return;
      if (!sameStamp(now, stamp)) this.settle(path);
      else if (this.wanted(now, this.deps.knownPaths())) void this.addNow(path);
    }, SETTLE_MS);
    this.settling.set(path, { stamp, timer });
  }

  private wanted(stamp: FileStamp, known: ReadonlySet<string>): boolean {
    return !known.has(stamp.path) && !this.adding.has(stamp.path) && !isPassedOver(this.deps.watch.getSnapshot(), stamp);
  }

  private async addNow(path: string): Promise<void> {
    const folder = folderOf(this.deps.watch.getSnapshot().folders, path);
    if (!folder) return;
    this.adding.add(path);
    try {
      const stamp = this.deps.vault.stamp(path);
      if (!stamp || (await this.sameAsPassedOver(stamp))) return;
      const added = await this.deps.add(path, folder.collectionId);
      const unopened = added === 'none' ? this.deps.vault.stamp(path) : null;
      if (unopened && this.inWatched(path)) this.deps.watch.passOver(unopened);
    } finally {
      this.adding.delete(path);
    }
  }

  private inWatched(path: string): boolean {
    return folderOf(this.deps.watch.getSnapshot().folders, path) !== null;
  }
}
