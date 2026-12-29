import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { movedPath } from '../library/watchedFolders';
import type { BookDraft, Crop } from '../scanJob/book/bookDraft';
import { printedParts } from '../scanJob/book/printedParts';
import { readWhole, setAsideUnreadable, writeWhole, type Disk } from './diskFiles';
import { isNumber, isString, listOf, rectOf } from './fileParse';

/** Where a note's statblock is printed: the Book, by its PDF's hash, and the statblock's frame, every part of it in reading order. */
export interface NoteOrigin {
  readonly sha256: string;
  readonly parts: readonly Crop[];
}

type Origins = Map<string, NoteOrigin>;

const FILE = 'note-origins.json';

function originOf(value: unknown): NoteOrigin | null {
  if (!isPlainRecord(value) || !isString(value.sha256)) return null;
  const parts = listOf(value.parts, (part): Crop | null => {
    const rect = isPlainRecord(part) ? rectOf(part.rect) : null;
    return isPlainRecord(part) && isNumber(part.page) && rect ? { page: part.page, rect } : null;
  });
  return parts && parts.length > 0 ? { sha256: value.sha256, parts } : null;
}

function parseOrigins(text: string): Origins | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.notes)) return null;
  return new Map(Object.entries(raw.notes).flatMap(([path, value]) => {
    const origin = originOf(value);
    return origin ? [[path, origin] as const] : [];
  }));
}

/**
 * Which Book, page and frame the statblock of each imported note came from, by the note's vault path, in one file of the
 * plugin's folder. It is kept here and never in the note, so nothing of a Book goes along with a note that is exported or
 * read by players. It outlives what it was learned from: a statblock taken out of its Book, whose record its next import
 * drops, and a Book the user forgot, of which it knows the hash alone, so the note can still say that the Book is gone and
 * finds it again once it is back.
 */
export class NoteOrigins {
  private origins: Origins = new Map();
  private loading: Promise<void> | null = null;
  private loaded = false;
  private queued: Promise<void> | null = null;
  private writing: Promise<void> | null = null;
  /** Changes that wait for the file to be read. */
  private asked = 0;
  private closed = false;
  /** The file stands and can be neither read nor set aside: it is not written over. */
  private held = false;

  constructor(private readonly disk: Disk, private readonly dir: string) {}

  /** Reads the file, once. */
  load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  /** Where the statblock of the note at `path` is printed; `null` for a note no Import wrote, and before `load` is done. */
  of(path: string): NoteOrigin | null {
    return this.origins.get(path) ?? null;
  }

  /** Learns where the notes `draft` records came from. */
  learn(draft: BookDraft): Promise<void> {
    return this.change((origins) => {
      const statblocks = new Map(draft.statblocks.map((statblock) => [statblock.id, statblock]));
      let changed = false;
      for (const { of, path } of draft.saved) {
        const statblock = of.kind === 'note' ? statblocks.get(of.id) : undefined;
        if (!statblock) continue;
        const origin: NoteOrigin = { sha256: draft.pdf.sha256, parts: printedParts(statblock) };
        if (JSON.stringify(origins.get(path)) === JSON.stringify(origin)) continue;
        origins.set(path, origin);
        changed = true;
      }
      return changed;
    });
  }

  /** The notes at `paths` are gone, taken back by the Undo of their import: another note under one of these names is none of the Book's. */
  forget(paths: readonly string[]): Promise<void> {
    return this.change((origins) => paths.filter((path) => origins.delete(path)).length > 0);
  }

  /** A file or folder moved in the vault: the notes at or below it are known where they are now. */
  moved(from: string, to: string): Promise<void> {
    return this.change((origins) => {
      const moving = [...origins].filter(([path]) => movedPath(path, from, to) !== path);
      for (const [path] of moving) origins.delete(path);
      for (const [path, origin] of moving) origins.set(movedPath(path, from, to), origin);
      return moving.length > 0;
    });
  }

  /** Whether a change is not on disk yet. */
  get hasPending(): boolean {
    return this.asked > 0 || this.writing !== null;
  }

  /** Resolves once every change asked for is written. */
  async flush(): Promise<void> {
    await this.loading;
    await this.writing;
  }

  /** The importer unloads: what was asked for is written, and nothing after. */
  async close(): Promise<void> {
    await this.loading;
    this.closed = true;
    await this.writing;
  }

  private change(edit: (origins: Origins) => boolean): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (!this.loaded) {
      this.asked++;
      return this.load().then(() => {
        this.asked--;
        return this.change(edit);
      });
    }
    return edit(this.origins) ? this.save() : Promise.resolve();
  }

  private async read(): Promise<void> {
    const { adapter, queue } = this.disk;
    const path = `${this.dir}/${FILE}`;
    await queue.run(FILE, async () => {
      this.origins = (await readWhole(adapter, path, parseOrigins, 'record of where the notes came from')) ?? this.origins;
      await setAsideUnreadable(adapter, path, parseOrigins);
    }).catch((error: unknown) => {
      this.held = true;
      console.error('[Atlas Books] Where the notes came from could not be read, and is not written', error);
    });
    this.loaded = true;
  }

  /** Writes the origins as they are once its turn comes, so changes made while a write waits ride on it. */
  private save(): Promise<void> {
    if (this.held) return Promise.resolve();
    this.queued ??= this.disk.queue.run(FILE, async () => {
      this.queued = null;
      const text = `${JSON.stringify({ version: 1, notes: Object.fromEntries(this.origins) })}\n`;
      await writeWhole(this.disk.adapter, this.dir, `${this.dir}/${FILE}`, text, this.disk.ensuredDirs);
    }).catch((error: unknown) => console.error('[Atlas Books] Where the notes came from could not be written', error));
    const current = this.queued;
    this.writing = current;
    void current.then(() => {
      if (this.writing === current) this.writing = null;
    });
    return current;
  }
}
