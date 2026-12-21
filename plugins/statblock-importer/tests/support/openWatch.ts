import type { Rect } from '../../src/panels/panelGeometry';
import type { PageBitmap } from '../../src/worker/protocol';
import { stage, type ReaderBook, type Stage } from './flightStage';
import { near, screenPixels, type Rgb } from './screenPixels';

/**
 * Watching a book's flights in a browser frame by frame: every animation slowed down, so the screen can be read at each
 * frame of it, and what of the book is drawn where.
 */

export const VIEW = { width: 1500, height: 1000 } as const;
export const RECT = { x: 300, y: 90, width: 1100, height: 760 } as const;
/** The pages' paper (`pageTurnScene.ts`): nothing on the map or a panel's surface has it. */
export const PAPER: Rgb = [244, 239, 228];
/** How much slower than in the app every animation plays. */
export const RATE = 1 / 12;

const animate = Element.prototype.animate;

/** Every animation made from now on plays at `RATE`, until `atSpeed`. */
export function slowDown(): void {
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>): Animation {
    const made = animate.apply(this, args);
    made.playbackRate = RATE;
    return made;
  };
}

export function atSpeed(): void {
  Element.prototype.animate = animate;
  for (const animation of document.getAnimations()) animation.playbackRate = 1;
}

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export const rectOf = (element: Element | null): Rect | null => {
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left, y: top, width, height };
};

export const union = (rects: (Rect | null)[]): Rect | null => {
  const found = rects.filter((rect): rect is Rect => rect !== null && rect.width > 0);
  if (found.length === 0) return null;
  const [x, y] = [Math.min(...found.map((each) => each.x)), Math.min(...found.map((each) => each.y))];
  return { x, y, width: Math.max(...found.map((each) => each.x + each.width)) - x, height: Math.max(...found.map((each) => each.y + each.height)) - y };
};

export const inside = (rect: Rect | null, x: number, y: number): boolean => rect !== null && x >= rect.x - 2 && x <= rect.x + rect.width + 2 && y >= rect.y - 2 && y <= rect.y + rect.height + 2;

/** Where the flying cover and the turning leaf are drawn now. */
export const covered = (): Rect | null => union([rectOf(document.querySelector('.asi-flight')), ...[...document.querySelectorAll('.asi-page-turn__strip, .asi-page-turn__face')].map(rectOf)]);
export const settled = (): boolean => !document.querySelector('.asi-flight, .asi-page-turn__leaf');

/** The pixels of paper in `area` where neither the cover nor the leaf is drawn. */
export async function paperBeside(area: Rect): Promise<number> {
  const over = covered();
  const pixel = await screenPixels();
  const seen = union([over, covered()]);
  let count = 0;
  for (let x = Math.ceil(area.x) + 2; x < area.x + area.width - 2; x += 3) for (let y = Math.ceil(area.y) + 2; y < area.y + area.height - 2; y += 3) if (!inside(seen, x, y) && near(pixel(x, y), PAPER, 6)) count++;
  return count;
}

/** A stage with a book of `pages` opened at `book.page` from Atlas's Books tab, slowed down unless `slowed` is false. */
export async function opened(pages: readonly PageBitmap[], book: Omit<ReaderBook, 'bitmaps'>, slowed = true): Promise<Stage> {
  const at = stage(RECT, true);
  await at.pictures.decode(at.covers.light, document);
  const card = rectOf(at.cards[1] ?? null);
  if (slowed) slowDown();
  at.layer.open(at.readerBook('light', at.covers.light, { ...book, bitmaps: pages }), card);
  return at;
}

export async function untilSettled(): Promise<void> {
  for (let tries = 0; tries < 400 && !settled(); tries++) await wait(25);
  await wait(400);
}
