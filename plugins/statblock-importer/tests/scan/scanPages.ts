import { setImmediate } from 'node:timers/promises';
import type { ScanSource } from '../../src/scan/scanBook';
import type { GrayImage, LayerLine, OcrEngine, OcrLine, Rect } from '../../src/scan/scanTypes';

/**
 * A book drawn for the tests: white pages 550 by 700 units, each with the frames it is given, and a
 * text layer that marks the first frame as a statblock's. Its pictures and its recogniser answer
 * only when a test lets them, so the order things finish in is the test's to choose.
 */

export const PAGE = { width: 550, height: 700 };

/** A statblock's printed box on a page, in page units; its border is one unit thick. */
export const BOX: Rect = { x0: 50, y0: 100, x1: 260, y1: 500 };

export interface DrawnPage {
  /** The frames drawn on the page; the first holds the anchors. None: a page without a statblock. */
  readonly frames: readonly Rect[];
  /** Upright lines drawn besides, as art over a box leaves them: `[x, y0, y1]`. */
  readonly strokes?: readonly (readonly [number, number, number])[];
}

function layerLine(text: string, x0: number, y0: number): LayerLine {
  const x1 = x0 + text.length * 5;
  return { text, x0, y0, x1, y1: y0 + 10, words: [{ text, x0, y0, x1, y1: y0 + 10, top: y0, bottom: y0 + 10 }] };
}

export function layerOf(page: DrawnPage): LayerLine[] {
  const [first] = page.frames;
  if (!first) return [layerLine('Nothing of note', 60, 150)];
  return [layerLine('Chapter', 60, 30), layerLine('AC 15', first.x0 + 10, first.y0 + 50), layerLine('HP 81', first.x0 + 10, first.y0 + 65)];
}

export function drawPage(page: DrawnPage, width: number): GrayImage {
  const scale = width / PAGE.width;
  const height = Math.round(PAGE.height * scale);
  const image: GrayImage = { width, height, data: new Uint8Array(width * height).fill(235) };
  const paint = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = Math.round(y0 * scale); y < Math.round(y1 * scale); y++) image.data.fill(40, y * width + Math.round(x0 * scale), y * width + Math.round(x1 * scale));
  };
  for (const frame of page.frames) {
    paint(frame.x0, frame.y0, frame.x0 + 1, frame.y1);
    paint(frame.x1, frame.y0, frame.x1 + 1, frame.y1);
    paint(frame.x0, frame.y0, frame.x1 + 1, frame.y0 + 1);
    paint(frame.x0, frame.y1, frame.x1 + 1, frame.y1 + 1);
    for (let y = frame.y0 + 50; y < frame.y1 - 20; y += 15) paint(frame.x0 + 10, y, frame.x1 - 20, y + 4);
  }
  for (const [x, y0, y1] of page.strokes ?? []) paint(x, y0, x + 1, y1);
  return image;
}

/** A promise a test settles by hand. */
export interface Held<Value> {
  readonly promise: Promise<Value>;
  resolve(value: Value): void;
  reject(error: Error): void;
}

export function held<Value>(): Held<Value> {
  let resolve = (_value: Value): void => {};
  let reject = (_error: Error): void => {};
  const promise = new Promise<Value>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export interface DrawnBook {
  readonly source: ScanSource;
  /** `page@width` of every picture asked for, in the order asked. */
  readonly rendered: string[];
  /** Hands out a page's picture; with an error, fails it instead. */
  show(page: number, error?: Error): void;
}

/** A book whose pictures are handed out by `show`, or at once when they are not held. */
export function drawnBook(pages: readonly DrawnPage[], holdPictures: boolean): DrawnBook {
  const rendered: string[] = [];
  const shown = pages.map(() => held<null>());
  const drawn = (page: number, width: number): GrayImage => drawPage(pages[page] ?? { frames: [] }, width);
  return {
    rendered,
    show: (page, error) => {
      if (error) shown[page]?.reject(error);
      else shown[page]?.resolve(null);
    },
    source: {
      pageCount: () => pages.length,
      pageSize: () => PAGE,
      layerLines: (page) => Promise.resolve(layerOf(pages[page] ?? { frames: [] })),
      renderGray: async (page, width) => {
        rendered.push(`${page}@${width}`);
        if (holdPictures) await shown[page]?.promise;
        return drawn(page, width);
      },
    },
  };
}

/** A recogniser that reads the same line in every band, and counts the bands it was given. */
export function sameLineEngine(line: OcrLine, bands: GrayImage[] = []): OcrEngine {
  return {
    recognise: (image) => {
      bands.push(image);
      return Promise.resolve([line]);
    },
  };
}

/** Lets everything that can go on without the test go on. */
export async function settled(): Promise<void> {
  await setImmediate();
}
