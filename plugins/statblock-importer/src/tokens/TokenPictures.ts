import { cutKey } from '../cutOut/cutChoice';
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
  /** Last crop object and side already settled or under way, for O(1) identity fast-paths during typing/progress updates. */
  crop: Crop | null;
  side: number;
  /** Last failed `(crop, side)` key so `follow()` does not loop-retry a failing render on every unrelated store update. */
  failedKey: string | null;
  /** A picture under way for another square or side; the one shown stays until it is there. */
  making: { readonly key: string; readonly controller: AbortController } | null;
}

const keyOf = (crop: Crop, side: number, revision: number): string => `${revision}|${crop.page}|${crop.rect.join(',')}${cutKey(crop.cut)}|${side}`;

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
  private lastTokens: readonly DraftToken[] | null = null;
  private side = FIRST_SIDE;
  private closed = false;

  /** `revision`: which layers of the PDF show, by a number. */
  constructor(private readonly draw: DrawPicture<P>, private readonly revision: () => number = () => 0) {}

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
    this.ensure(token.id, token.crop, true);
  }

  /**
   * The book's tokens as they are now: a token drawn since gets its picture, one whose square changed is drawn again
   * where it had a picture, and one removed lets its picture go. The first call only learns the tokens: a list asks for
   * those it shows.
   */
  follow(tokens: readonly DraftToken[]): void {
    if (this.closed || tokens === this.lastTokens) return;
    const prev = this.lastTokens;
    this.lastTokens = tokens;
    if (prev !== null && this.known !== null && tokens.length === prev.length) {
      let sameCrops = true;
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i]!.id !== prev[i]!.id || tokens[i]!.crop !== prev[i]!.crop) {
          sameCrops = false;
          break;
        }
      }
      if (sameCrops) return;
    }
    const now = new Map<string, Crop>();
    for (const token of tokens) now.set(token.id, token.crop);
    const before = this.known;
    this.known = now;
    let removed = false;
    for (const [id, entry] of this.entries) {
      if (!now.has(id)) {
        this.releaseEntry(id, entry);
        removed = true;
      }
    }
    if (removed) this.tell();
    if (!before) return;
    for (const [id, crop] of now) {
      const prevCrop = before.get(id);
      if (prevCrop === undefined) this.ensure(id, crop, false);
      else if (prevCrop !== crop && this.entries.has(id)) this.ensure(id, crop, false);
    }
  }

  /** The pages may show otherwise now (`revision`): every picture is drawn again, the one before shown until then. */
  drawAnew(): void {
    for (const [id, entry] of this.entries) {
      const { crop } = entry;
      entry.crop = null;
      if (crop) this.ensure(id, crop, false);
    }
  }

  /** The book closes, or the importer unloads: every picture is let go and none is drawn again. */
  dispose(): void {
    this.closed = true;
    for (const [id, entry] of this.entries) this.releaseEntry(id, entry);
    this.known = null;
    this.lastTokens = null;
    this.listeners.clear();
  }

  private ensure(id: string, crop: Crop, fromWant: boolean): void {
    if (this.closed) return;
    const targetSide = this.side;
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { picture: null, key: null, crop: null, side: 0, failedKey: null, making: null };
      this.entries.set(id, entry);
    } else if (entry.crop === crop && entry.side === targetSide && (entry.making !== null || (entry.failedKey === null ? entry.key !== null : !fromWant))) {
      return;
    }
    const key = keyOf(crop, targetSide, this.revision());
    if (entry.key === key && entry.making) {
      // Back to the square whose picture shows: what was being drawn meanwhile would come over it.
      entry.making.controller.abort();
      entry.making = null;
    }
    if (entry.key === key || entry.making?.key === key || (!fromWant && entry.failedKey === key)) {
      entry.crop = crop;
      entry.side = targetSide;
      if (entry.key === key) entry.failedKey = null;
      return;
    }
    entry.making?.controller.abort();
    const controller = new AbortController();
    const held = entry;
    held.crop = crop;
    held.side = targetSide;
    held.failedKey = null;
    held.making = { key, controller };
    this.draw(crop, targetSide, controller.signal).then((picture) => {
      if (controller.signal.aborted || this.entries.get(id) !== held) {
        picture.close();
        return;
      }
      held.picture?.close();
      held.picture = picture;
      held.key = key;
      held.failedKey = null;
      held.making = null;
      this.tell();
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      held.making = null;
      held.failedKey = key;
      console.error('[Atlas Books] A token\'s picture could not be drawn', error);
    });
  }

  private releaseEntry(id: string, entry: Entry<P>): void {
    entry.making?.controller.abort();
    entry.picture?.close();
    this.entries.delete(id);
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
