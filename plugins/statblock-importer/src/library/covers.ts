import { openPdfDocument, type PdfWorkers } from '../book/pdfDocument';
import type { CoverFiles } from '../store/bookFiles';
import { stoppedTask, type PdfFileInput } from '../worker/protocol';

/**
 * Book covers: page 1 drawn once by the PDF worker, about `COVER_WIDTH` pixels wide, and kept as a picture in the
 * plugin's own folder (`covers/<sha256>.png`), so the library shows its books without opening a PDF. One cover is
 * drawn at a time.
 */

export const COVER_WIDTH = 320;

/** The covers kept, as a store the library follows: which books have one, and the way to draw one. */
export class Covers {
  private known = new Set<string>();
  private readonly queued = new Map<string, () => Promise<ArrayBuffer>>();
  private running = false;
  private disposed = false;
  /** The covers forgotten while the folder is read: the folder may still list them. */
  private forgottenInLoad: Set<string> | null = null;
  /** One address per cover until it is written again: Obsidian stamps a file of a hidden folder with the time on every call, and a new address loads the picture anew. */
  private readonly addresses = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  /** Who waits for a cover asked for to be drawn, or to end without one. */
  private readonly waiting = new Map<string, (() => void)[]>();

  constructor(private readonly files: CoverFiles) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The books with a cover. */
  readonly getSnapshot = (): ReadonlySet<string> => this.known;

  /** Reads which covers the folder holds; a cover drawn or forgotten while it is read stays so. */
  async load(): Promise<void> {
    const forgotten = new Set<string>();
    this.forgottenInLoad = forgotten;
    let added = false;
    try {
      const held = await this.files.hashes();
      let next: Set<string> | null = null;
      for (const sha256 of held) {
        if (forgotten.has(sha256) || this.known.has(sha256)) continue;
        next ??= new Set(this.known);
        next.add(sha256);
      }
      if (next) {
        this.known = next;
        added = true;
      }
    } finally {
      if (this.forgottenInLoad === forgotten) this.forgottenInLoad = null;
    }
    if (added) this.tell();
  }

  /** The address the cover is shown by. */
  src(sha256: string): string {
    const known = this.addresses.get(sha256);
    if (known !== undefined) return known;
    const address = this.files.resourcePath(sha256);
    this.addresses.set(sha256, address);
    return address;
  }

  /** The cover's file in the plugin's folder, drawn or not. */
  path(sha256: string): string {
    return this.files.path(sha256);
  }

  /** Draws the cover with `render` once the covers asked for before are drawn; a book with one, or one asked for already, is passed over. */
  make(sha256: string, render: () => Promise<ArrayBuffer>): void {
    if (this.disposed || this.known.has(sha256) || this.queued.has(sha256)) return;
    this.queued.set(sha256, render);
    void this.drain();
  }

  /** Resolves once the cover asked for is drawn, or its drawing ended without one; at once where none is asked for. */
  settled(sha256: string): Promise<void> {
    if (!this.queued.has(sha256)) return Promise.resolve();
    return new Promise((resolve) => this.waiting.set(sha256, [...this.waiting.get(sha256) ?? [], resolve]));
  }

  /** The book's cover is no longer asked for or shown; its file goes with the book's files. */
  forgotten(sha256: string): void {
    this.queued.delete(sha256);
    this.release(sha256);
    this.addresses.delete(sha256);
    this.forgottenInLoad?.add(sha256);
    if (!this.known.delete(sha256)) return;
    this.known = new Set(this.known);
    this.tell();
  }

  /** The importer unloads: no cover asked for is drawn, and one being drawn is not written. */
  dispose(): void {
    this.disposed = true;
    this.queued.clear();
    for (const sha256 of [...this.waiting.keys()]) this.release(sha256);
  }

  /** Removes the cover of a book the library no longer holds. */
  async remove(sha256: string): Promise<void> {
    this.forgotten(sha256);
    await this.files.remove(sha256);
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let next = this.queued.entries().next(); !next.done; next = this.queued.entries().next()) {
        const [sha256, render] = next.value;
        try {
          // A cover kept from before the folder was read is not drawn again; one asked for no more (forgotten, asked for
          // anew by the book opened again) is not taken.
          if (await this.files.exists(sha256)) {
            if (this.queued.get(sha256) === render) this.keep(sha256);
          } else {
            await this.write(sha256, await render());
          }
        } catch (error: unknown) {
          if (!stoppedTask(error)) console.error('[Atlas Books] The cover could not be drawn', error);
        }
        if (this.queued.get(sha256) === render) this.queued.delete(sha256);
        if (!this.queued.has(sha256)) this.release(sha256);
      }
    } finally {
      this.running = false;
    }
  }

  private async write(sha256: string, data: ArrayBuffer): Promise<void> {
    if (this.disposed) return;
    // The book may have been forgotten while its cover was drawn.
    if (!(await this.files.write(sha256, data, () => this.queued.has(sha256))) || !this.queued.has(sha256)) return;
    this.addresses.delete(sha256);
    this.keep(sha256);
  }

  private keep(sha256: string): void {
    if (this.known.has(sha256)) return;
    this.known = new Set([...this.known, sha256]);
    this.tell();
  }

  private release(sha256: string): void {
    const waiting = this.waiting.get(sha256) ?? [];
    this.waiting.delete(sha256);
    for (const resolve of waiting) resolve();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Page 1 of a PDF no job holds, drawn as a cover from a document opened for it alone; it refuses a PDF whose hash is not `sha256`. */
export async function coverOfPdf(workers: PdfWorkers, sha256: string, data: PdfFileInput): Promise<ArrayBuffer> {
  // Raw bytes are copied for each open because ArrayBuffers are transferred; paths and Blobs are shared as-is.
  const opening = await openPdfDocument({ workers, file: () => Promise.resolve(data instanceof ArrayBuffer ? data.slice(0) : data), sampleText: false, unchanged: () => false, missingFile: 'The PDF is gone.' });
  if (opening?.kind !== 'opened') throw new Error('The PDF there is another one.');
  const { document } = opening;
  try {
    if (document.info.sha256 !== sha256) throw new Error('The PDF there is another one.');
    return await document.pagePicture(0, COVER_WIDTH);
  } finally {
    document.close();
  }
}
