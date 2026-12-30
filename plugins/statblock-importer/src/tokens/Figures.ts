import { cutKey } from '../cutOut/cutChoice';
import type { PageFigure } from '../cutOut/work/CutOuts';
import type { Mask } from '../cutOut/cutOut';
import type { Rect } from '../geometry/rect';
import type { Crop } from '../scanJob/book/bookDraft';
import { outlinePath } from './figureOutline';

/** A figure cut out of its page, for as long as `Figures.use` lends it. */
export interface Figure {
  /** Clear around the figure. */
  readonly bitmap: ImageBitmap;
  /** The part of the page it covers, in page points. */
  readonly area: Rect;
  /** Its outline as an SVG path in page points. */
  readonly outline: () => string;
}

export type FigureOutcome = 'found' | 'none';

/** Pictures of figures kept after use: some 4 MB each. */
const KEPT = 4;
/** Upper bound on retained metadata/outline entries so huge sessions stay bounded. */
const MAX_HELD = 256;
/** Figures cut at once: the worker cuts one after another, and one drawn just now waits for no more than these. */
const AT_ONCE = 2;
/** The longer side, in pixels, an outline is traced at. */
const TRACED = 512;

interface Held {
  readonly crop: Crop;
  users: number;
  outcome: FigureOutcome | null;
  /** The figure under way or there; `null` before it is asked for and once its picture was let go. */
  figure: Promise<PageFigure | null> | null;
  picture: PageFigure | null;
  outline: string | null;
  start: (() => void) | null;
}

function maskOfPicture(source: ImageBitmap): Mask | null {
  const scale = Math.min(1, TRACED / Math.max(source.width, source.height, 1));
  const [width, height] = [Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale))];
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  const { data: rgba } = context.getImageData(0, 0, width, height);
  const data = new Uint8Array(width * height);
  for (let at = 0; at < data.length; at++) data[at] = rgba[at * 4 + 3]!;
  return { width, height, data };
}

/**
 * The figures of a book's squares as the screen shows them: the token list, the pages and the moment one is lifted ask
 * for the same figure at about the same time, and get one. The one asked for last is cut first, so a square drawn just
 * now waits for no list. Whether a figure was found, and its outline, are kept once known; of the pictures only the last few.
 */
export class Figures {
  private readonly held = new Map<string, Held>();
  private readonly listeners = new Set<() => void>();
  private readonly waiting: Held[] = [];
  private running = 0;
  private closed = false;

  /** `revision`: which layers of the PDF show, by a number; the figures of others are others. */
  constructor(private readonly cut: (crop: Crop) => Promise<PageFigure | null>, private readonly revision: () => number = () => 0) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Whether the square has a figure; `null` until that is known. */
  outcome(crop: Crop): FigureOutcome | null {
    return this.held.get(this.keyOf(crop))?.outcome ?? null;
  }

  /** The figure's outline, once it was traced. */
  outline(crop: Crop): string | null {
    return this.held.get(this.keyOf(crop))?.outline ?? null;
  }

  /**
   * Lends the figure of `crop` to `use` until what that answers has settled; `null` where none was found. A figure
   * nobody waits for any more (`signal`) is not cut.
   */
  async use<T>(crop: Crop, use: (figure: Figure | null) => T | Promise<T>, signal?: AbortSignal): Promise<T> {
    const held = this.holdOf(crop);
    held.users++;
    let left = false;
    const leave = (): void => {
      if (left) return;
      left = true;
      held.users--;
      this.trim();
    };
    signal?.addEventListener('abort', leave, { once: true });
    try {
      const picture = await this.pictureOf(held);
      if (signal?.aborted || this.closed) throw new DOMException('Aborted', 'AbortError');
      const bitmap = picture?.bitmap.bitmap;
      if (!picture || !bitmap) return await use(null);
      return await use({ bitmap, area: picture.area, outline: () => this.traced(held, bitmap, picture.area) });
    } finally {
      signal?.removeEventListener('abort', leave);
      leave();
    }
  }

  dispose(): void {
    this.closed = true;
    for (const held of this.waiting.splice(0)) held.start?.();
    for (const held of this.held.values()) this.release(held);
    this.held.clear();
    this.listeners.clear();
  }

  private keyOf(crop: Crop): string {
    return `${this.revision()}|${crop.page}|${crop.rect.join(',')}${cutKey(crop.cut)}`;
  }

  /** What is held for the square, now the last asked for. */
  private holdOf(crop: Crop): Held {
    const key = this.keyOf(crop);
    const held = this.held.get(key) ?? { crop, users: 0, outcome: null, figure: null, picture: null, outline: null, start: null };
    this.held.delete(key);
    this.held.set(key, held);
    return held;
  }

  private pictureOf(held: Held): Promise<PageFigure | null> {
    held.figure ??= this.turn(held).then(() => {
      // Everyone who asked has gone: a later one asks anew.
      if (held.users === 0 || this.closed) throw new DOMException('Aborted', 'AbortError');
      return this.cut(held.crop);
    }).then((picture) => {
      if (this.closed) {
        picture?.bitmap.bitmap?.close();
        throw new DOMException('Aborted', 'AbortError');
      }
      held.picture = picture;
      held.outcome = picture ? 'found' : 'none';
      if (picture?.outline !== undefined) held.outline = picture.outline;
      this.tell();
      return picture;
    }).catch((error: unknown) => {
      held.figure = null;
      throw error;
    }).finally(() => {
      this.running--;
      this.next();
      this.trim();
    });
    return held.figure;
  }

  private turn(held: Held): Promise<void> {
    return new Promise((resolve) => {
      held.start = resolve;
      this.waiting.push(held);
      this.next();
    });
  }

  private next(): void {
    while (this.running < AT_ONCE) {
      const held = this.waiting.pop();
      if (!held) return;
      this.running++;
      held.start?.();
      held.start = null;
    }
  }

  private traced(held: Held, bitmap: ImageBitmap, area: Rect): string {
    if (held.outline === null) {
      const mask = maskOfPicture(bitmap);
      held.outline = mask ? outlinePath(mask, area) : '';
      this.tell();
    }
    return held.outline;
  }

  /** Lets the pictures go that nobody uses, but the last few, and caps metadata entries. */
  private trim(): void {
    let over = [...this.held.values()].filter(({ picture }) => picture !== null).length - KEPT;
    for (const held of this.held.values()) {
      if (over <= 0) break;
      if (held.picture === null || held.users > 0) continue;
      this.release(held);
      over--;
    }
    if (this.held.size <= MAX_HELD) return;
    for (const [key, held] of this.held) {
      if (this.held.size <= MAX_HELD) return;
      if (held.picture === null && held.users === 0 && (held.figure === null || held.outcome === 'none')) this.held.delete(key);
    }
  }

  private release(held: Held): void {
    held.picture?.bitmap.bitmap?.close();
    held.picture = null;
    held.figure = null;
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
