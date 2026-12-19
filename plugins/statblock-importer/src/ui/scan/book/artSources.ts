import type { Crop, DraftArt } from '../../../scanJob/book/bookDraft';
import { artKey } from '../../../scanJob/book/bookPlan';

/** How a picture's address is made: a vault picture's resource path, or a page square drawn as a picture. */
export interface ArtMaker {
  vaultSrc(path: string): string | null;
  cropPicture(crop: Crop, signal: AbortSignal): Promise<Blob>;
}

export interface ObjectUrls {
  create(blob: Blob): string;
  revoke(url: string): void;
}

interface Entry {
  src: string | null;
  users: number;
  /** The `blob:` address made for a page square, revoked with the entry. */
  owned: string | null;
  readonly controller: AbortController;
}

const BROWSER_URLS: ObjectUrls = {
  create: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
};

/**
 * The addresses the book shows statblocks' art by, in the strip's sheets and at the boxes on the
 * pages: one per picture, made for the first that shows it and shared by all, so each picture is
 * drawn and decoded once. It is let go (a page square's address revoked) once nothing shows it, a
 * turn later, so a part shown again at once keeps it.
 */
export class ArtSources {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly maker: ArtMaker,
    private readonly urls: ObjectUrls = BROWSER_URLS,
    private readonly later: (run: () => void) => void = (run) => void window.setTimeout(run, 0),
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The address `art` is shown by; `null` until it is made, or where it cannot be. */
  src(art: DraftArt | null): string | null {
    return art ? this.entries.get(artKey(art))?.src ?? null : null;
  }

  /** Shows `art` until the call handed back; its address is made for the first that shows it. */
  retain(art: DraftArt): () => void {
    const key = artKey(art);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = this.make(art);
      this.entries.set(key, entry);
      this.tell();
    }
    entry.users++;
    const held = entry;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      held.users--;
      if (held.users === 0) this.later(() => this.freeIdle(key, held));
    };
  }

  dispose(): void {
    for (const [key, entry] of [...this.entries]) this.free(key, entry);
  }

  private make(art: DraftArt): Entry {
    const entry: Entry = { src: null, users: 0, owned: null, controller: new AbortController() };
    if (art.kind !== 'crop') {
      entry.src = this.maker.vaultSrc(art.kind === 'vault' ? art.path : art.imagePath);
      return entry;
    }
    const { signal } = entry.controller;
    this.maker.cropPicture(art.crop, signal).then((blob) => {
      if (signal.aborted) return;
      entry.owned = this.urls.create(blob);
      entry.src = entry.owned;
      this.tell();
    }, (error: unknown) => {
      if (!signal.aborted) console.error('[Atlas Statblock Importer] The art could not be drawn', error);
    });
    return entry;
  }

  private freeIdle(key: string, entry: Entry): void {
    if (entry.users === 0 && this.entries.get(key) === entry) this.free(key, entry);
  }

  private free(key: string, entry: Entry): void {
    entry.controller.abort();
    if (entry.owned) this.urls.revoke(entry.owned);
    this.entries.delete(key);
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
