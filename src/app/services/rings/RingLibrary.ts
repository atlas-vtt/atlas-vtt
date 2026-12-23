import { TFile, type App, type EventRef, type TAbstractFile } from 'obsidian';
import { BUILT_IN_RING_IDS, builtInRing, shownBuiltInRing } from '../../tokenLooks/builtInRings';
import { LOOK_SCALE, type Ring } from '../../tokenLooks/lookTypes';
import { readRing } from '../../tokenLooks/readLook';
import type { PictureRef, ShownRing } from '../../tokenLooks/shownLook';
import { newId } from '../../utils/ids';
import { clamp } from '../../utils/math';
import { baseName } from '../../utils/pathUtils';
import { SerialLock } from '../../utils/serialLock';
import type { StoredRecord } from '../recordFiles/recordLayout';
import { isBesideRings, RING_FORMAT, RingFiles, RINGS_FOLDER } from './ringFiles';

/** A ring of the library: built in, or one of the vault's own with its file. */
export interface LibraryRing {
  readonly ring: Ring;
  readonly shown: ShownRing;
  readonly builtIn: boolean;
  /** Written by a newer Atlas: shown, never changed. Built-in rings cannot be changed either. */
  readonly readOnly: boolean;
}

/** A new ring: its pictures name files of `files` it is added with. */
export type NewRing = Omit<Ring, 'id'>;

const PICTURE_FIELDS = ['picture', 'animation', 'background', 'shape'] as const;

/** A field of a ring that names a picture beside its file. */
export type RingPictureField = (typeof PICTURE_FIELDS)[number];

/** What may change of a ring: anything but its id and its pictures. */
export type RingEdit = Partial<Omit<Ring, 'id' | (typeof PICTURE_FIELDS)[number]>>;

/** How much taller than wide a ring's picture may be drawn, or wider than tall: no more than a ring may span. */
const MAX_ASPECT = LOOK_SCALE.max;

/**
 * The ring as a token shows it, its pictures as vault paths beside its file, each only once it is there
 * (`has`). What its file says of its size is held within what a token can show: its opening inside its picture.
 */
function shownOwnRing(ring: Ring, has: (name: string) => boolean): ShownRing {
  const beside = (name: string): PictureRef => ({ kind: 'vault', path: `${RINGS_FOLDER}/${name}` });
  const present = (name: string | undefined): PictureRef | null => (name && has(name) ? beside(name) : null);
  const aspect = clamp(ring.aspect ?? 1, 1 / MAX_ASPECT, MAX_ASPECT);
  const { x, y, radius, reach } = ring.opening;
  return Object.freeze({
    id: ring.id,
    builtIn: false,
    picture: beside(ring.picture),
    animation: present(ring.animation),
    opening: { x: clamp(x, -1, 1), y: clamp(y, -aspect, aspect), radius: clamp(radius, 0, 1), ...(reach !== undefined && { reach: clamp(reach, 0, 2 * Math.max(1, aspect)) }) },
    aspect,
    shape: present(ring.shape),
    span: clamp(ring.span, LOOK_SCALE.min, LOOK_SCALE.max),
    recolours: ring.colouring === 'recolour',
    background: present(ring.background),
  });
}

/** What tells one state of a listed ring from another: its file, and which of its pictures are there. */
const ringKey = (entry: LibraryRing): string => (entry.builtIn ? entry.ring.id : JSON.stringify([entry.ring, entry.readOnly, entry.shown]));

const BUILT_IN: readonly LibraryRing[] = BUILT_IN_RING_IDS.map((id) => ({ ring: builtInRing(id)!, shown: shownBuiltInRing(id)!, builtIn: true, readOnly: true }));

const libraries = new WeakMap<App, RingLibrary>();

/**
 * The rings a token can wear: those that come with Atlas, then the vault's own (`atlas-vtt/rings/<id>.json`,
 * their pictures beside them), by name. It follows the files that sync brings, changes or takes away
 * while Atlas runs; an own ring is listed once its file and its picture are both there.
 */
export class RingLibrary {
  private readonly files: RingFiles;
  private readonly listeners = new Set<(changed: ReadonlySet<string>) => void>();
  private readonly refs: EventRef[] = [];
  private listed: readonly LibraryRing[] = BUILT_IN;
  private byId = new Map(BUILT_IN.map((entry) => [entry.ring.id, entry]));
  private keys = new Map(BUILT_IN.map((entry) => [entry.ring.id, ringKey(entry)]));
  /** Changes of own rings' pictures, one after another: each reads what it replaces from the files as the one before left them. */
  private readonly changes = new SerialLock();

  static forApp(app: App): RingLibrary {
    let library = libraries.get(app);
    if (!library) {
      library = new RingLibrary(app);
      libraries.set(app, library);
    }
    return library;
  }

  private constructor(private readonly app: App) {
    this.files = new RingFiles(app);
    this.files.onChange(() => this.relist());
    const besideChanged = (file: TAbstractFile, oldPath?: string): void => {
      if (isBesideRings(file.path) || (oldPath !== undefined && isBesideRings(oldPath))) this.relist();
    };
    this.refs.push(
      app.vault.on('create', (file) => besideChanged(file)),
      app.vault.on('delete', (file) => besideChanged(file)),
      app.vault.on('rename', (file, oldPath) => {
        if (file instanceof TFile && isBesideRings(oldPath) && isBesideRings(file.path)) this.followPicture(baseName(oldPath), file.name);
        besideChanged(file, oldPath);
      }),
    );
  }

  /** Reads the rings folder once: every call after the first answers when that read is done. Until then `list` holds the built-in rings and those added since, and `onChange` tells when the rest are there. */
  load(): Promise<void> {
    return this.files.load();
  }

  /** Whether the rings folder was read (`load`), so `list` holds every ring the vault has. */
  isLoaded(): boolean {
    return this.files.isLoaded();
  }

  /** Every ring a token can wear now; the same array while nothing changed. */
  list(): readonly LibraryRing[] {
    return this.listed;
  }

  /** The ring of `id`, or null where none is listed (deleted, or its picture not there yet). */
  get(id: string): LibraryRing | null {
    return this.byId.get(id) ?? null;
  }

  /**
   * Adds a ring of the vault's own: its pictures first, each under the ring's id so no two rings
   * share a file name, then its file. `files` holds the pictures its fields name.
   */
  async add(ring: NewRing, files: Readonly<Record<string, ArrayBuffer>>): Promise<LibraryRing> {
    const id = newId('ring');
    const stored: Record<string, unknown> = { ...ring, id };
    /** Each picture given, under the name it is written as: once, however many fields name it. */
    const named = new Map<string, string>();
    for (const field of PICTURE_FIELDS) {
      const name = ring[field];
      if (name === undefined) continue;
      if (!files[name]) throw new Error(`[RingLibrary] No file was given for the ${field} ${name}`);
      if (!named.has(name)) named.set(name, `${id}-${name.replace(/[/\\]/g, '-')}`);
      stored[field] = named.get(name);
    }
    if (!readRing(stored)) throw new Error('[RingLibrary] A ring needs a picture');
    await this.ensureFolder();
    const written: string[] = [];
    try {
      for (const [name, file] of named) {
        await this.app.vault.createBinary(`${RINGS_FOLDER}/${file}`, files[name]!);
        written.push(file);
      }
    } catch (error) {
      await this.trashBeside(written);
      throw error;
    }
    this.files.create(stored as StoredRecord);
    await this.files.flush();
    const added = this.get(id);
    if (!added) throw new Error(`[RingLibrary] The ring ${id} could not be added`);
    return added;
  }

  /** Changes a ring of the vault's own; on disk the change goes onto what its file holds then, so fields of a newer Atlas stay. */
  update(id: string, change: RingEdit): void {
    const entry = this.get(id) ?? this.ownRing(id);
    if (!entry || entry.readOnly) throw new Error(`[RingLibrary] The ring ${id} cannot be changed`);
    const fields = Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'id' && !(PICTURE_FIELDS as readonly string[]).includes(key)));
    this.files.update(id, (stored) => ({ ...stored, ...fields }));
  }

  /**
   * Changes a ring of the vault's own with new pictures (`null` takes an optional one away): each written beside it under
   * a name of its own, never over a file something may show, then the ring's file; replaced pictures no other ring names
   * go to the trash.
   */
  replace(id: string, change: RingEdit, files: Partial<Record<RingPictureField, { readonly name: string; readonly data: ArrayBuffer } | null>>): Promise<void> {
    return this.changes.run(() => this.replaceNow(id, change, files));
  }

  private async replaceNow(id: string, change: RingEdit, files: Partial<Record<RingPictureField, { readonly name: string; readonly data: ArrayBuffer } | null>>): Promise<void> {
    const entry = this.ownRing(id);
    if (!entry || entry.readOnly || files.picture === null) throw new Error(`[RingLibrary] The ring ${id} cannot be changed`);
    const named = new Map<RingPictureField, string | null>();
    await this.ensureFolder();
    for (const field of PICTURE_FIELDS) {
      const file = files[field];
      if (file === undefined) continue;
      const name = file && `${id}-${newId(field).slice(-8)}-${file.name.replace(/[/\\]/g, '-')}`;
      if (file && name) await this.app.vault.createBinary(`${RINGS_FOLDER}/${name}`, file.data);
      named.set(field, name);
    }
    const fields = Object.fromEntries(Object.entries(change).filter(([key]) => key !== 'id' && !(PICTURE_FIELDS as readonly string[]).includes(key)));
    this.files.update(id, (stored) => {
      const next: StoredRecord = { ...stored, ...fields };
      for (const [field, name] of named) {
        if (name === null) delete next[field];
        else next[field] = name;
      }
      return next;
    });
    await this.files.flush();
    const kept = new Set(this.files.entries().flatMap((stored) => PICTURE_FIELDS.map((field) => stored[field])));
    await this.trashBeside([...named.keys()].flatMap((field) => entry.ring[field] ?? []).filter((old) => !kept.has(old)));
  }

  /** Puts a ring of the vault's own in the trash, its file and the pictures no other ring names. */
  remove(id: string): Promise<void> {
    return this.changes.run(async () => {
      const entry = this.ownRing(id);
      if (!entry) return;
      this.files.remove(id);
      await this.files.flush();
      const others = new Set(this.files.entries().flatMap((stored) => PICTURE_FIELDS.map((field) => stored[field])));
      await this.trashBeside(PICTURE_FIELDS.flatMap((field) => entry.ring[field] ?? []).filter((name) => !others.has(name)));
    });
  }

  /** Trashes the files `names` beside the ring files, each once. */
  private async trashBeside(names: readonly string[]): Promise<void> {
    for (const name of new Set(names)) {
      const file = this.app.vault.getFileByPath(`${RINGS_FOLDER}/${name}`);
      if (file) await this.app.fileManager.trashFile(file);
    }
  }

  /** Calls `listener` with the ids of the rings that came, changed or went; returns what stops it. */
  onChange(listener: (changed: ReadonlySet<string>) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Settles once every change made so far is on disk. */
  flush(): Promise<void> {
    return this.files.flush();
  }

  /** The file that holds the ring `id` of the vault's own, listed or not; null where none does. */
  pathOf(id: string): string | null {
    return this.files.pathOf(id);
  }

  /** A ring file another part of Atlas (an import) has just written, taken in without waiting for the vault's event. */
  recordWrite(path: string, text: string): void {
    this.files.recordWrite(path, text);
  }

  /**
   * A picture renamed beside the rings stays the picture of every ring that named it. One moved out of
   * the folder is gone for them, as a deleted one is: a ring names only files beside it.
   */
  private followPicture(from: string, to: string): void {
    if (from === to || !isBesideRings(`${RINGS_FOLDER}/${to}`)) return;
    for (const stored of this.files.entries()) {
      const named = PICTURE_FIELDS.filter((field) => stored[field] === from);
      // A newer Atlas's file is never rewritten: its ring waits for the picture under its old name.
      if (named.length === 0 || (typeof stored.format === 'number' && stored.format > RING_FORMAT)) continue;
      this.files.update(stored.id, (onDisk) => ({ ...onDisk, ...Object.fromEntries(named.filter((field) => onDisk[field] === from).map((field) => [field, to])) }));
    }
  }

  destroy(): void {
    for (const ref of this.refs.splice(0)) this.app.vault.offref(ref);
    this.files.destroy();
    this.listeners.clear();
    libraries.delete(this.app);
  }

  /** An own ring as its file holds it, listed or not (its picture may be missing). */
  private ownRing(id: string): LibraryRing | null {
    const stored = this.files.entries().find((record) => record.id === id);
    const ring = stored ? readRing(stored) : null;
    if (!stored || !ring || this.byId.get(id)?.builtIn) return null;
    return { ring, shown: shownOwnRing(ring, (name) => this.isBeside(name)), builtIn: false, readOnly: typeof stored.format === 'number' && stored.format > RING_FORMAT };
  }

  /** Whether the file `name` lies beside the ring files. */
  private isBeside(name: string): boolean {
    return this.app.vault.getAbstractFileByPath(`${RINGS_FOLDER}/${name}`) instanceof TFile;
  }

  private relist(): void {
    const own = this.files.entries()
      .flatMap((stored) => this.ownRing(stored.id) ?? [])
      .filter(({ ring }) => this.isBeside(ring.picture))
      .sort((a, b) => a.ring.name.localeCompare(b.ring.name) || a.ring.id.localeCompare(b.ring.id));
    const listed = [...BUILT_IN, ...own];
    const keys = new Map(listed.map((entry) => [entry.ring.id, ringKey(entry)]));
    const changed = new Set([...keys.keys(), ...this.keys.keys()].filter((id) => keys.get(id) !== this.keys.get(id)));
    if (changed.size === 0) return;
    this.keys = keys;
    this.listed = listed;
    this.byId = new Map(listed.map((entry) => [entry.ring.id, entry]));
    for (const listener of [...this.listeners]) listener(changed);
  }

  private async ensureFolder(): Promise<void> {
    if (!this.app.vault.getFolderByPath(RINGS_FOLDER)) await this.app.vault.createFolder(RINGS_FOLDER).catch(() => undefined);
  }
}
