import type { Mask, PageArt } from '../../src/cutOut/cutOut';
import { CutHost } from '../../src/cutOut/work/CutHost';
import { CutOuts } from '../../src/cutOut/work/CutOuts';
import { PointHost } from '../../src/cutOut/work/PointHost';
import type { Rect } from '../../src/geometry/rect';
import type { ImageDraw, RenderedImage } from '../../src/source/pdfTypes';

/**
 * A page of creatures and a network that finds them by their colour, all edges on whole tens of points, to see which
 * figure a square comes to whatever happened before. As the real one it answers a square and a place in two ways, and
 * makes a stroke otherwise on what it saw itself than on a figure it is told.
 */

const SIZE = { width: 600, height: 800 };
/** Painted into a scene, close enough for one square to hold two; the last two are one picture the book stores. */
export const CREATURES: readonly Rect[] = [[60, 60, 140, 180], [150, 80, 290, 200], [100, 210, 260, 330], [360, 100, 500, 260], [120, 500, 220, 640], [220, 480, 340, 640]];
/** What a creature is seen of while the second layer covers its right side. */
const covered = ([x0, y0, x1, y1]: Rect): Rect => [x0, y0, x1 - 40, y1];
const STORED: Rect = [100, 460, 360, 660];
const isStored = (index: number): boolean => index >= CREATURES.length - 2;

function fill(rgba: Uint8ClampedArray, width: number, [x0, y0, x1, y1]: Rect, colour: readonly [number, number, number, number]): void {
  const pixel = new Uint32Array(new Uint8ClampedArray(colour).buffer)[0]!;
  const pixels = new Uint32Array(rgba.buffer);
  const [left, right] = [Math.max(0, Math.round(x0)), Math.min(width, Math.round(x1))];
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(pixels.length / width, Math.round(y1)); y++) if (right > left) pixels.fill(pixel, y * width + left, y * width + right);
}

function artOf(area: Rect, framed: Rect, scale: number, layer: number): PageArt {
  const [width, height] = [Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale)];
  const stored = framed[1] >= 380;
  const draw = (ground: readonly [number, number, number, number], shown: (index: number) => boolean): RenderedImage => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    fill(rgba, width, [0, 0, width, height], ground);
    CREATURES.map(layer === 0 ? (creature) => creature : covered).forEach((creature, index) => {
      if (shown(index)) fill(rgba, width, creature.map((each, at) => (each - area[at % 2]!) * scale) as unknown as Rect, [10 + index * 10, 0, 0, 255]);
    });
    return { width, height, rgba };
  };
  return { source: stored ? 'stored' : 'painted', bare: draw([250, 250, 250, 255], () => true), art: stored ? draw([0, 0, 0, 0], isStored) : null, known: { width, height, data: new Uint8Array(width * height).fill(128) }, print: [] };
}

const creatureAt = ({ rgba }: RenderedImage, at: number): number => (rgba[at * 4]! < 200 ? rgba[at * 4]! : 0);
const maskOf = ({ width, height }: RenderedImage, inside: (at: number) => boolean): Mask => ({ width, height, data: Uint8Array.from({ length: width * height }, (_, at) => (inside(at) ? 255 : 0)) });

/** The creature a square holds most of. */
function largestIn(image: RenderedImage, framed: Rect): Mask {
  const count = new Map<number, number>();
  for (let y = Math.max(0, Math.round(framed[1])); y < Math.min(image.height, framed[3]); y += 4) {
    for (let x = Math.max(0, Math.round(framed[0])); x < Math.min(image.width, framed[2]); x += 4) {
      const creature = creatureAt(image, y * image.width + x);
      if (creature) count.set(creature, (count.get(creature) ?? 0) + 1);
    }
  }
  const [most] = [...count].sort((a, b) => b[1] - a[1]);
  return maskOf(image, (at) => most !== undefined && creatureAt(image, at) === most[0]);
}

/** One worker, which knows nothing yet. */
function worker(looked: () => void): { readonly host: CutHost; readonly points: PointHost } {
  const host = new CutHost({
    prepare: (image, framed, _print, found) => {
      const first = (): Mask => {
        looked();
        return largestIn(image, framed);
      };
      return {
        mask: () => Promise.resolve(found ?? first()),
        steer: (strokes, from) => {
          const start = from ?? found ?? first();
          const data = start.data.slice();
          for (const { keep, radius, points } of strokes) {
            const reach = from ?? found ? radius : radius * 3;
            const [x, y] = [points[0]!, points[1]!];
            for (let row = Math.max(0, Math.round(y - reach)); row < Math.min(start.height, Math.round(y + reach)); row++) {
              data.fill(keep ? 255 : 0, row * start.width + Math.max(0, Math.round(x - reach)), row * start.width + Math.max(0, Math.min(start.width, Math.round(x + reach))));
            }
          }
          return Promise.resolve({ ...start, data });
        },
      };
    },
    paper: () => null,
    settle: (bare, likely) => {
      const rgba = bare.rgba.slice();
      likely.data.forEach((value, at) => { rgba[at * 4 + 3] = value; });
      return { ...bare, rgba };
    },
    toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
    encode: (image, square) => Promise.resolve(shapeOf(image, square).buffer as ArrayBuffer),
  });
  const pointed = (image: RenderedImage, at: { readonly x: number; readonly y: number }): Promise<{ readonly count: number; readonly mask: (index: number) => Promise<Mask> } | null> => {
    looked();
    const creature = creatureAt(image, Math.floor(at.y) * image.width + Math.floor(at.x));
    const whole = maskOf(image, (each) => creature > 0 && creatureAt(image, each) === creature);
    if (!creature) return Promise.resolve(null);
    const columns = Array.from({ length: image.width }, (_, x) => x).filter((x) => whole.data[Math.floor(at.y) * image.width + x]);
    const middle = (columns[0]! + columns.at(-1)!) / 2;
    return Promise.resolve({ count: 2, mask: (index) => Promise.resolve(index === 0 ? whole : { ...whole, data: whole.data.map((value, each) => (each % image.width < middle ? value : 0)) }) });
  };
  return { host, points: new PointHost({ pointed, paper: () => null, know: host.know }) };
}

const CELLS = 24;
const EDGE = 2;

/** The figure in `square` of an image: in it, not in it, or, where its edge runs within a few pixels, neither. */
export function shapeOf({ width, height, rgba }: RenderedImage, square: Rect): Uint8Array {
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && rgba[(y * width + x) * 4 + 3]! > 127;
  const step = (square[2] - square[0]) / CELLS;
  return Uint8Array.from({ length: CELLS * CELLS }, (_, at) => {
    const [x, y] = [Math.floor(square[0] + ((at % CELLS) + 0.5) * step), Math.floor(square[1] + (Math.floor(at / CELLS) + 0.5) * step)];
    const around = [inside(x, y), inside(x - EDGE, y - EDGE), inside(x + EDGE, y - EDGE), inside(x - EDGE, y + EDGE), inside(x + EDGE, y + EDGE)];
    return around.every(Boolean) ? 1 : around.some(Boolean) ? 2 : 0;
  });
}

export interface StandInBook {
  readonly cuts: CutOuts;
  /** How often the network looked. */
  readonly looks: () => number;
  /** The worker is another, at once, while the next page is drawn, or whenever one is. */
  readonly loseWorker: (when?: 'now' | 'drawing' | 'each drawing') => void;
  /** So many other places were pointed at since. */
  readonly pointElsewhere: (times: number) => void;
  /** Another layer of the PDF shows, at once or while the next page is drawn. */
  readonly turnLayer: (when?: 'now' | 'drawing') => void;
  readonly layer: () => 0 | 1;
}

/** A book opened anew, with a worker that knows nothing; `layer`: which of its two shows. */
export function standInBook(layer: 0 | 1 = 0): StandInBook {
  let looks = 0;
  const looked = (): void => { looks++; };
  let now = worker(looked);
  let revision = layer;
  let drawing: { readonly happen: () => void; readonly again: boolean }[] = [];
  const pictures: readonly ImageDraw[] = [{ bbox: STORED, visible: STORED, kind: 'image' }];
  const cuts = new CutOuts({
    pageSize: () => SIZE,
    renderRevision: () => revision,
    imageDraws: () => Promise.resolve(pictures),
    pageArt: (_page, area, framed, scale) => {
      const art = artOf(area, framed, scale, revision % 2);
      for (const { happen } of drawing) happen();
      drawing = drawing.filter(({ again }) => again);
      return Promise.resolve(art);
    },
  }, { ask: (request) => now.host.answer(request), point: (request) => now.points.answer(request) });
  const at = (when: 'now' | 'drawing' | 'each drawing', happen: () => void): void => {
    if (when === 'now') happen();
    else drawing.push({ happen, again: when === 'each drawing' });
  };
  return {
    cuts,
    looks: () => looks,
    loseWorker: (when = 'now') => at(when, () => { now = worker(looked); }),
    pointElsewhere: (times) => {
      for (let each = 0; each < times; each++) now.host.know(`elsewhere ${each}`, { square: STORED, place: { area: STORED, scale: 1 }, found: null });
    },
    layer: () => (revision % 2 ? 1 : 0),
    turnLayer: (when = 'now') => at(when, () => { revision++; }),
  };
}
