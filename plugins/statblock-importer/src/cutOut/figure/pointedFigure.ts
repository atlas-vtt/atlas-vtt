import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask } from '../cutOut';
import { creatureWorth } from './choosePointed';
import { logitsOfMask, maskOfLogits, toView, viewAround, viewOfAll, type FigureView } from './figureView';
import { boxAround, figureCells, overlap, togetherWith } from './gridMask';
import type { HintPoint } from './network/hints';
import type { MaskDecoder } from './network/maskDecoder';
import { onPrint, printBlocks } from './printBlocks';
import { bounded, settled } from './searchFigure';

/** A place of an image, in its pixels. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

type Asked = Pick<MaskDecoder, 'answer'>;
type Ask = (view: FigureView, question: (network: Asked) => Promise<Float32Array>) => Promise<Float32Array>;

/** Where a first look sees a figure so large, of what it sees, a closer one would see no more of it. */
const CLOSE = 0.8;
/** What two looks at one figure share of all they cover, at least. */
const SAME = 0.6;

/**
 * The creature at a place of an image, found in all of it and then looked at closely; `null` where there is print or
 * nothing that looks like one.
 */
export async function pointedFigure(image: RenderedImage, at: Place, print: readonly Rect[], ask: Ask): Promise<Mask | null> {
  const blocks = printBlocks(print);
  if (onPrint(blocks, at.x, at.y)) return null;
  const all = viewOfAll(image, [0, 0, image.width, image.height], blocks);
  let found: Float32Array | null = null;
  await ask(all, async (network) => {
    found = await readings(network, all, at);
    return found ?? new Float32Array(0);
  });
  if (!found) return null;
  const mask = maskOfLogits(image, all, found);
  const box = boxAround(figureCells(found, all));
  if (!box) return null;
  const [x0, y0, x1, y1] = box.map((value) => value / all.scale) as [number, number, number, number];
  const near = viewAround(image, [x0, y0, x1, y1], blocks);
  if (near.scale * CLOSE < all.scale) return mask;
  const seen = logitsOfMask(near, mask);
  const point = hint(near, at);
  const closer = await ask(near, async (network) => togetherWith(settled(await network.answer({ points: [point], box: boxAround(figureCells(seen, near)), mask: bounded(seen) })), point.x, point.y));
  // The closer look is for the outline. One that sees another figure has lost the thread.
  return overlap(figureCells(closer, near), figureCells(seen, near)) >= SAME ? maskOfLogits(image, near, closer) : mask;
}

function hint(view: FigureView, { x, y }: Place): HintPoint {
  const [across, down] = toView(view, x, y);
  return { x: across, y: down, figure: true };
}

/** The best of what the point may mean, by itself and with the box of each meaning drawn around it. */
async function readings(network: Asked, view: FigureView, at: Place): Promise<Float32Array | null> {
  const point = hint(view, at);
  let best: { readonly logits: Float32Array; readonly worth: number } | null = null;
  const consider = (reading: Float32Array): void => {
    const logits = togetherWith(reading, point.x, point.y);
    const worth = creatureWorth(logits, view);
    if (worth !== null && (!best || worth > best.worth)) best = { logits, worth };
  };
  const first = await network.answer({ points: [point], box: null, mask: null });
  const meant = first.readings.map(({ logits }) => logits);
  for (const logits of [...meant, first.fine, first.sure]) consider(logits);
  for (const logits of meant) {
    const box = boxAround(figureCells(logits, view));
    if (box) consider((await network.answer({ points: [point], box, mask: null })).fine);
  }
  return (best as { readonly logits: Float32Array } | null)?.logits ?? null;
}
