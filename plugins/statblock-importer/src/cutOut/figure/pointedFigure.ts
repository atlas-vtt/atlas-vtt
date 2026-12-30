import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask } from '../cutOut';
import { creatureWorth } from './choosePointed';
import { logitsOfMask, maskOfLogits, toView, viewAround, viewOfAll, type FigureView } from './figureView';
import { boxAround, CELL, figureCells, overlap, togetherWith } from './gridMask';
import { MASK_SIZE, type HintPoint } from './network/hints';
import type { MaskDecoder } from './network/maskDecoder';
import { onPrint, printBlocks } from './printBlocks';
import { bounded, settled } from './searchFigure';

/** A place of a page or an image. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

/** What a place of an image may mean, the creature it most likely does first: then another, larger or smaller. */
export interface PointedFigures {
  readonly count: number;
  mask(index: number): Promise<Mask>;
}

type Asked = Pick<MaskDecoder, 'answer'>;
type Ask = (view: FigureView, question: (network: Asked) => Promise<Float32Array>) => Promise<Float32Array>;

/** Where a first look sees a figure so large, of what it sees, a closer one would see no more of it. */
const CLOSE = 0.8;
/** What two looks at one figure share of all they cover, at least. */
const SAME = 0.6;
/** Readings that share more than this are one. */
const ALIKE = 0.7;
/** More than this many meanings nobody clicks through. */
const MOST = 4;

/** Looks at all of the image; `null` where there is print, or nothing that looks like a creature. */
export async function pointedFigures(image: RenderedImage, at: Place, print: readonly Rect[], ask: Ask): Promise<PointedFigures | null> {
  const blocks = printBlocks(print);
  if (onPrint(blocks, at.x, at.y)) return null;
  const all = viewOfAll(image, [0, 0, image.width, image.height], blocks);
  let found: readonly Float32Array[] = [];
  await ask(all, async (network) => {
    found = distinct(await readings(network, all, at), all);
    return found[0] ?? new Float32Array(0);
  });
  if (found.length === 0) return null;
  const masks = new Map<number, Promise<Mask>>();
  return {
    count: found.length,
    mask(index): Promise<Mask> {
      const logits = found[index];
      if (!logits) return Promise.reject(new RangeError('No such reading.'));
      const known = masks.get(index);
      if (known) return known;
      const seen = closer(image, all, blocks, at, logits, ask);
      masks.set(index, seen);
      return seen;
    },
  };
}

/** What was found in all of the image, looked at again as large as it fits. */
async function closer(image: RenderedImage, all: FigureView, blocks: readonly (readonly Rect[])[], at: Place, found: Float32Array, ask: Ask): Promise<Mask> {
  const mask = maskOfLogits(image, all, found);
  const box = boxAround(figureCells(found, all));
  if (!box) return mask;
  const near = viewAround(image, box.map((value) => value / all.scale) as [number, number, number, number], blocks);
  if (near.scale * CLOSE < all.scale) return mask;
  const seen = logitsOfMask(near, mask);
  const point = hint(near, at);
  const again = await ask(near, async (network) => togetherWith(settled(await network.answer({ points: [point], box: boxAround(figureCells(seen, near)), mask: bounded(seen) })), point.x, point.y));
  // The closer look is for the outline. One that sees another figure has lost the thread.
  return overlap(figureCells(again, near), figureCells(seen, near)) >= SAME ? maskOfLogits(image, near, again) : mask;
}

function hint(view: FigureView, { x, y }: Place): HintPoint {
  const [across, down] = toView(view, x, y);
  return { x: across, y: down, figure: true };
}

interface Reading {
  readonly logits: Float32Array;
  readonly worth: number;
}

/** What the point may mean: by itself, with the box of each meaning drawn around it, and with more points of the larger ones. */
async function readings(network: Asked, view: FigureView, at: Place): Promise<Reading[]> {
  const point = hint(view, at);
  const found: Reading[] = [];
  const consider = (reading: Float32Array): void => {
    const logits = togetherWith(reading, point.x, point.y);
    const worth = creatureWorth(logits, view);
    if (worth !== null) found.push({ logits, worth });
  };
  const first = await network.answer({ points: [point], box: null, mask: null });
  const meant = first.readings.map(({ logits }) => logits);
  for (const logits of [...meant, first.fine, first.sure]) consider(logits);
  for (const logits of meant) {
    const box = boxAround(figureCells(logits, view));
    if (box) consider((await network.answer({ points: [point], box, mask: null })).fine);
  }
  for (const logits of meant.slice(1)) {
    const more = pointsOf(logits, view);
    if (more.length > 0) consider((await network.answer({ points: [point, ...more], box: null, mask: null })).fine);
  }
  return found;
}

/** Points near the top, in the middle and near the foot of a reading. */
const SPREAD = [0.12, 0.5, 0.88] as const;

function pointsOf(logits: Float32Array, view: FigureView): HintPoint[] {
  const cells: number[] = [];
  figureCells(logits, view).forEach((filled, cell) => { if (filled) cells.push(cell); });
  return SPREAD.flatMap((share) => {
    const cell = cells[Math.floor(cells.length * share)];
    return cell === undefined ? [] : [{ x: ((cell % MASK_SIZE) + 0.5) * CELL, y: (Math.floor(cell / MASK_SIZE) + 0.5) * CELL, figure: true }];
  });
}

/** The readings by their worth, each unlike those before it. */
function distinct(found: readonly Reading[], view: FigureView): Float32Array[] {
  const kept: { readonly logits: Float32Array; readonly cells: Uint8Array }[] = [];
  for (const { logits } of [...found].sort((a, b) => b.worth - a.worth)) {
    const cells = figureCells(logits, view);
    if (kept.length < MOST && kept.every((other) => overlap(other.cells, cells) < ALIKE)) kept.push({ logits, cells });
  }
  return kept.map(({ logits }) => logits);
}
