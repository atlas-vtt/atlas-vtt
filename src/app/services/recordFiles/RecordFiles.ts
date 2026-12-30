import { TAbstractFile, TFile, type App, type EventRef } from 'obsidian';
import { createKept, processKept } from '../../plugin/cutWrites';
import { ensureFolder, isPathTaken } from '../../plugin/vaultFolders';
import { isWithin, type RecordLayout, type StoredRecord } from './recordLayout';
import { SecondLooks } from './SecondLooks';
import { parentPath } from '../../utils/pathUtils';

export type { RecordLayout, StoredRecord } from './recordLayout';

interface RecordFile<Stored> {
  text: string;
  /** Null for a file that holds no record (broken JSON, no id). */
  record: Stored | null;
}

/**
 * Records kept as vault files, one per record, so they sync and travel like any other file. It
 * follows creates, edits, deletes and renames (a sync delivering another device's change),
 * recognises its own writes by their text and tells its listeners about every change. Where two
 * files hold one id (a conflict copy) the lower path holds it. Edits are taken in at once and
 * written in order in the background (`flush`); a file is changed by applying the edit to what it
 * holds then, so a field another device wrote survives, and what it holds is not taken back while
 * edits of its record wait to be written, which memory has and the file does not yet. A file that cannot be used gets a second look
 * (`SecondLooks`) before its record is let go. A renamed record's file (or folder) takes the new name.
 */
export class RecordFiles<Stored extends StoredRecord> {
  private readonly files = new Map<string, RecordFile<Stored>>();
  /** Raised for a path whenever an event makes a read of it under way stale. */
  private readonly versions = new Map<string, number>();
  /** How many edits of each record (by id) wait to be written. */
  private readonly unwritten = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private readonly refs: EventRef[] = [];
  private readonly secondLooks: SecondLooks;
  private cache: Stored[] | null = null;
  private writes: Promise<void> = Promise.resolve();
  private loading: Promise<void> | null = null;
  private loaded = false;

  protected constructor(protected readonly app: App, private readonly layout: RecordLayout<Stored>) {
    this.secondLooks = new SecondLooks(layout.warnsUnreadable === true);
    this.refs.push(
      app.vault.on('create', (file) => this.written(file)),
      app.vault.on('modify', (file) => this.written(file)),
      app.vault.on('delete', (file) => this.deleted(file.path)),
      app.vault.on('rename', (file, oldPath) => this.renamed(file, oldPath)),
    );
  }

  /** Reads the records' folder once, through the adapter, which does not wait for the vault's index. */
  load(): Promise<void> {
    return (this.loading ??= this.readFolder(this.layout.root).finally(() => {
      this.loaded = true;
      this.changed();
    }));
  }

  /** Whether the records' folder was read once (`load`), so the entries are what the vault holds. */
  isLoaded(): boolean {
    return this.loaded;
  }

  /** The stored records, the first file per id by path; the same array while nothing changed. */
  entries(): readonly Stored[] {
    if (this.cache) return this.cache;
    const seen = new Set<string>();
    this.cache = this.holders().flatMap((path) => {
      const record = this.files.get(path)?.record;
      if (!record || seen.has(record.id)) return [];
      seen.add(record.id);
      return [record];
    });
    return this.cache;
  }

  /** The file that holds the record `id`, or null when none does. */
  pathOf(id: string): string | null {
    return this.holders().find((path) => this.files.get(path)?.record?.id === id) ?? null;
  }

  /** The record files in the order they hold an id: those named after their record first where the layout says so, then by path. */
  private holders(): string[] {
    const paths = [...this.files.keys()].sort();
    if (this.layout.namedHolds !== true) return paths;
    const named = (path: string): boolean => this.layout.isNamedAfter(this.layout.namedPath(path), this.nameOf(path));
    return [...paths.filter(named), ...paths.filter((path) => !named(path))];
  }

  /** Writes a new record under `name` (its record's own name where none is given). */
  create(record: Stored, name: unknown = record.name): void {
    const path = this.layout.recordPathIn(this.layout.freeNamedPath(name, (candidate) => this.isTaken(candidate)));
    this.bump(path);
    this.files.set(path, { text: this.layout.text(record), record });
    this.changed();
    this.enqueue(() => this.writeNew(record.id));
  }

  /**
   * Writes a new record at `path`, a record file the layout names after nothing (one that lives in
   * another record's folder). Should a file already stand there once it is written (another
   * device's, delivered meanwhile), `change` is applied to what it holds instead. `report`: whether it took the record.
   */
  createAt(path: string, record: Stored, change: (stored: Stored) => Stored, report?: (saved: boolean) => void): void {
    if (!this.layout.isRecordPath(path)) throw new Error(`Not a ${this.layout.kind} file: ${path}`);
    this.bump(path);
    this.files.set(path, { text: this.layout.text(record), record });
    this.changed();
    this.enqueueEdit(record.id, () => this.writeAt(record.id, change), report);
  }

  /** Changes the record; on disk the change is applied to what the file holds then. */
  update(id: string, change: (stored: Stored) => Stored, report?: (saved: boolean) => void): void {
    const path = this.pathOf(id);
    const record = path ? this.files.get(path)?.record : null;
    if (!path || !record) throw new Error(`No ${this.layout.kind} file holds ${id}`);
    // A campaign file's first save may have failed, leaving only the copy in memory.
    if (report) return this.createAt(path, change(record), change, report);
    const next = change(record);
    this.bump(path);
    this.files.set(path, { text: this.layout.text(next), record: next });
    this.changed();
    this.enqueueEdit(id, () => this.writeChange(id, change));
  }

  /** Removes every file (or folder) that holds the record, conflict copies included, so none brings it back. */
  remove(id: string): void {
    const paths = [...this.files.keys()].filter((path) => this.files.get(path)?.record?.id === id);
    if (paths.length === 0) return;
    for (const path of paths) this.files.delete(path);
    this.changed();
    this.enqueue(async () => {
      for (const path of paths) {
        const named = this.app.vault.getAbstractFileByPath(this.layout.namedPath(path));
        if (named) await this.app.fileManager.trashFile(named);
      }
    });
  }

  /** Text another part of Atlas has just written to a record file, taken in without waiting for the vault's event. */
  recordWrite(path: string, text: string): void {
    if (!this.layout.isRecordPath(path) || this.files.get(path)?.text === text) return;
    this.bump(path);
    this.files.set(path, { text, record: this.layout.read(text) });
    this.changed();
  }

  /** The record `id` as the disk holds it now, read back through the adapter; null when no file holds it or it cannot be read. */
  async onDisk(id: string): Promise<Stored | null> {
    const path = this.pathOf(id);
    if (path === null) return null;
    try {
      const read = this.layout.read(await this.app.vault.adapter.read(path));
      return read?.id === id ? read : null;
    } catch {
      return null;
    }
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Whether an edit waits to be on disk. */
  hasUnwritten(): boolean {
    return this.unwritten.size > 0;
  }

  /** Settles once every edit made so far is on disk. */
  flush(): Promise<void> {
    return this.writes;
  }

  destroy(): void {
    for (const ref of this.refs.splice(0)) this.app.vault.offref(ref);
    this.secondLooks.stop();
    this.listeners.clear();
  }

  private enqueue(write: () => Promise<void>): void {
    this.writes = this.writes.then(write).catch((error: unknown) => {
      console.error(`[Atlas] Writing a ${this.layout.kind} file failed:`, error);
    });
  }

  private enqueueEdit(id: string, write: () => Promise<boolean>, report?: (saved: boolean) => void): void {
    this.unwritten.set(id, (this.unwritten.get(id) ?? 0) + 1);
    this.enqueue(async () => {
      let saved = false;
      try {
        saved = await write();
      } finally {
        const left = (this.unwritten.get(id) ?? 1) - 1;
        if (left > 0) this.unwritten.set(id, left);
        else this.unwritten.delete(id);
        report?.(saved);
      }
    });
  }

  private async writeNew(id: string): Promise<void> {
    let path = this.pathOf(id);
    const entry = path ? this.files.get(path) : undefined;
    if (!path || !entry) return;
    const { vault } = this.app;
    if (vault.getAbstractFileByPath(this.layout.namedPath(path))) {
      // Another file took the name meanwhile (a sync); this one takes the next free name.
      this.files.delete(path);
      path = this.layout.recordPathIn(this.layout.freeNamedPath(entry.record?.name, (candidate) => this.isTaken(candidate)));
      this.files.set(path, entry);
    }
    await ensureFolder(this.app, parentPath(path));
    await createKept(this.app, path, entry.text);
  }

  /** Writes where the record is when its turn comes: a rename of its folder moved it meanwhile. */
  private async writeAt(id: string, change: (stored: Stored) => Stored): Promise<boolean> {
    const path = this.pathOf(id);
    if (path === null || this.app.vault.getFileByPath(path)) return this.writeChange(id, change);
    await ensureFolder(this.app, parentPath(path));
    const entry = this.pathOf(id) === path ? this.files.get(path) : undefined;
    return entry ? createKept(this.app, path, entry.text).then(() => true) : this.writeAt(id, change);
  }

  private async writeChange(id: string, change: (stored: Stored) => Stored): Promise<boolean> {
    const path = this.pathOf(id);
    const file = path ? this.app.vault.getFileByPath(path) : null;
    if (!path || !file) return false;
    let applied = false;
    let written = '';
    let isReadable = true;
    await processKept(this.app, file, (text) => {
      const onDisk = this.layout.read(text);
      isReadable = onDisk !== null;
      // A file that no longer holds the record is left as it is.
      const next = onDisk?.id === id ? change(onDisk) : null;
      applied = next !== null && next !== onDisk;
      written = next === null ? text : this.layout.text(next);
      return written;
    });
    // Moved or deleted meanwhile, which memory followed: nothing is taken in under the path it had.
    if (this.pathOf(id) !== path) return applied;
    // Left alone as it was; memory keeps its record until a second look says the same.
    if (!isReadable) return this.lookAgain(path), false;
    // An edit taken in meanwhile is written after this one; memory holds it already.
    if ((this.unwritten.get(id) ?? 0) <= 1 && this.files.get(path)?.text !== written) {
      this.files.set(path, { text: written, record: this.layout.read(written) });
      this.changed();
    }
    await this.followName(id, path);
    return applied;
  }

  /** A renamed record's file or folder takes the new name. */
  private async followName(id: string, path: string): Promise<void> {
    const name = this.nameOf(path);
    const named = this.layout.namedPath(path);
    if (this.pathOf(id) !== path || this.layout.isNamedAfter(named, name)) return;
    const target = this.layout.freeNamedPath(name, (candidate) => this.isTaken(candidate, named));
    const file = this.app.vault.getAbstractFileByPath(named);
    if (target === named || !file) return;
    await this.app.fileManager.renameFile(file, target);
    this.move(path, this.layout.recordPathIn(target));
  }

  /** What the record in the file at `path` names its file after. */
  private nameOf(path: string): unknown {
    const record = this.files.get(path)?.record;
    return record && this.layout.nameOf ? this.layout.nameOf(record) : record?.name;
  }

  private isTaken(path: string, except: string | null = null): boolean {
    const lower = path.toLowerCase();
    if (except !== null && except.toLowerCase() === lower) return false;
    return [...this.files.keys()].some((known) => isWithin(known.toLowerCase(), lower)) || isPathTaken(this.app, path);
  }

  private async readFolder(folder: string): Promise<void> {
    const { adapter } = this.app.vault;
    if (!(await adapter.exists(folder))) return;
    const listed = await adapter.list(folder);
    for (const path of listed.files) if (this.layout.isRecordPath(path)) await this.read(path, () => adapter.read(path));
    for (const child of listed.folders) await this.readFolder(child);
  }

  private written(file: TAbstractFile): void {
    if (!(file instanceof TFile) || !this.layout.isRecordPath(file.path)) return;
    void this.read(file.path, () => this.app.vault.read(file));
  }

  private async read(path: string, text: () => Promise<string>, isSecondLook = false): Promise<void> {
    this.secondLooks.drop(path);
    const version = this.bump(path);
    const read = await text().catch((error: unknown) => {
      console.error(`[Atlas] Could not read the ${this.layout.kind} ${path}:`, error);
      return null;
    });
    if (this.versions.get(path) !== version) return;
    const record = read === null ? null : this.layout.read(read);
    const held = this.files.get(path);
    if (record) this.secondLooks.readable(path);
    else if (isSecondLook) this.secondLooks.stayedUnreadable(path);
    else this.lookAgain(path);
    // Until its second look, a file that cannot be used changes nothing about the record it held.
    if (read === null || held?.text === read || (held?.record && ((!record && !isSecondLook) || this.unwritten.has(held.record.id)))) return;
    this.files.set(path, { text: read, record });
    this.changed();
  }

  private lookAgain(path: string): void {
    this.secondLooks.later(path, () => { void this.read(path, () => this.app.vault.adapter.read(path), true); });
  }

  private deleted(path: string): void {
    this.secondLooks.forget(path);
    if (this.layout.isRecordPath(path)) this.bump(path);
    const gone = [...this.files.keys()].filter((known) => isWithin(known, path));
    for (const known of gone) { this.bump(known); this.files.delete(known); }
    if (gone.length > 0) this.changed();
  }

  /** Files move without being read again; a file moved in from elsewhere is read. */
  private renamed(file: TAbstractFile, oldPath: string): void {
    const moved = [...this.files.keys()].filter((known) => isWithin(known, oldPath));
    for (const known of moved) this.move(known, file.path + known.slice(oldPath.length));
    this.secondLooks.forget(oldPath);
    const arrived = file instanceof TFile ? [file] : this.app.vault.getFiles().filter((child) => isWithin(child.path, file.path));
    for (const child of arrived) if (!this.files.has(child.path)) this.written(child);
  }

  private move(from: string, to: string): void {
    const entry = this.files.get(from);
    if (!entry) return;
    this.bump(from);
    this.files.delete(from);
    if (this.layout.isRecordPath(to)) this.files.set(to, entry);
    if (this.secondLooks.drop(from) && this.files.has(to)) this.lookAgain(to);
    this.changed();
  }

  private bump(path: string): number {
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
    return this.versions.get(path) ?? 0;
  }

  private changed(): void {
    this.cache = null;
    for (const listener of [...this.listeners]) listener();
  }
}
