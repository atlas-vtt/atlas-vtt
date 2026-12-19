import type { Crop, DraftToken } from '../scanJob/book/bookDraft';

/** A picture held for a token: closed once let go. */
export interface HeldPicture {
  readonly width: number;
  readonly height: number;
  close(): void;
}

/** Draws a token's square at `side` device pixels across. */
export type DrawPicture<P extends HeldPicture> = (crop: Crop, side: number, signal: AbortSignal) => Promise<P>;

/** The side a picture is drawn at before a list has said its own: an 80 px token at twice the screen's pixels. */
export const FIRST_SIDE = 160;

interface Entry<P> {
  /** The picture shown, and the square and side it was drawn for. */
  picture: P | null;
  key: string | null;
  /** A picture under way for another square or side; the one shown stays until it is there. */
  making: { readonly key: string; readonly controller: AbortController } | null;
}

const keyOf = (crop: Crop, side: number): string => `${crop.page}|${crop.rect.join(',')}|${side}`;

/**
 * Each token's picture in the token list, drawn once from the book's pages at the list's size and held for that token:
 * whatever page shows, through the book resting and waking, and whatever the page renders' cache lets go. A token drawn
 * gets its picture at once; a square moved or resized is drawn again, its old picture shown until the new one replaces
 * it; a token removed lets its picture go, and every picture goes with the book.
 */
export class TokenPictures<P extends HeldPicture = ImageBitmap> {
  private readonly entries = new Map<string, Entry<P>>();
  private readonly listeners = new Set<() => void>();
  private known: ReadonlyMap<string, Crop> | null = null;
  private side = FIRST_SIDE;
  private closed = false;

  constructor(private readonly draw: DrawPicture<P>) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The picture shown for the token; `null` until its first is drawn. */
  picture(id: string): P | null {
    return this.entries.get(id)?.picture ?? null;
  }

  /** A list shows `token` at `side` device pixels: its picture is drawn where it has none for its square and that side. */
  want(token: DraftToken, side: number): void {
    this.side = side;
    this.ensure(token.id, token.crop);
  }

  /**
   * The book's tokens as they are now: a token drawn since gets its picture, one whose square changed is drawn again
   * where it had a picture, and one removed lets its picture go. The first call only learns the tokens: a list asks for
   * those it shows.
   */
  follow(tokens: readonly DraftToken[]): void {
    const now = new Map(tokens.map((token) => [token.id, token.crop]));
    const before = this.known;
    this.known = now;
    for (const [id, entry] of [...this.entries]) if (!now.has(id)) this.free(id, entry);
    if (!before) return;
    for (const [id, crop] of now) {
      if (!before.has(id) || this.entries.has(id)) this.ensure(id, crop);
    }
  }

  /** The book closes, or the importer unloads: every picture is let go and none is drawn again. */
  dispose(): void {
    this.closed = true;
    for (const [id, entry] of [...this.entries]) this.free(id, entry);
    this.listeners.clear();
  }

  private ensure(id: string, crop: Crop): void {
    if (this.closed) return;
    const key = keyOf(crop, this.side);
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { picture: null, key: null, making: null };
      this.entries.set(id, entry);
    }
    if (entry.key === key || entry.making?.key === key) return;
    entry.making?.controller.abort();
    const controller = new AbortController();
    const held = entry;
    held.making = { key, controller };
    this.draw(crop, this.side, controller.signal).then((picture) => {
      if (controller.signal.aborted || this.entries.get(id) !== held) {
        picture.close();
        return;
      }
      held.picture?.close();
      held.picture = picture;
      held.key = key;
      held.making = null;
      this.tell();
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      held.making = null;
      console.error('[Atlas Statblock Importer] A token\'s picture could not be drawn', error);
    });
  }

  private free(id: string, entry: Entry<P>): void {
    entry.making?.controller.abort();
    entry.picture?.close();
    this.entries.delete(id);
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
