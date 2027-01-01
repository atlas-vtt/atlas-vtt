import { rectCentre, rectWidth, type Rect } from '../../geometry/rect';
import type { Stroke } from '../work/cutProtocol';
import { chooseReading } from './chooseReading';
import type { FigureView } from './figureView';
import { boxAround, figureAt, figureCells } from './gridMask';
import type { HintPoint } from './network/hints';
import type { Answer, MaskDecoder } from './network/maskDecoder';
import { onPrint } from './printBlocks';
import { hintPoints } from './strokes';

/** The questions asked of the network for a square, and for a stroke on what it found. Masks are logits (`gridMask.ts`). */

type Asked = Pick<MaskDecoder, 'answer'>;

/** The square is drawn by hand and the figure often reaches past it. */
const LOOSER = 1.12;
/** Places of the square, by its sides: just inside its corners there is mostly ground, down its middle mostly figure. */
const UPPER_CORNERS = [[0.03, 0.03], [0.97, 0.03]] as const;
const LOWER_CORNERS = [[0.03, 0.97], [0.97, 0.97]] as const;
const MIDDLE = [0.5, 0.5] as const;
const AROUND_MIDDLE = [[0.5, 0.35], [0.5, 0.65]] as const;
/** The figure goes on through the lower edge more often than not. */
const ALL_THE_WAY_DOWN = [[0.5, 0.3], [0.5, 0.7], [0.5, 0.9]] as const;

type Place = readonly [across: number, down: number];

/** The network was trained on masks of its own within these logits. */
const FURTHEST = 32;

export const bounded = (logits: Float32Array): Float32Array => logits.map((logit) => Math.min(FURTHEST, Math.max(-FURTHEST, logit)));

/** The mask for hints that leave no doubt, with the finer mask of the same: each is wrong in other places. */
export function settled({ sure, fine }: Answer): Float32Array {
  return fine.map((logit, cell) => logit + (sure[cell] ?? 0));
}

export async function firstMask(network: Asked, view: FigureView): Promise<Float32Array> {
  const [x0, y0, x1, y1] = view.framed;
  const at = ([across, down]: Place): { readonly x: number; readonly y: number } => ({ x: x0 + (x1 - x0) * across, y: y0 + (y1 - y0) * down });
  const figure = (...places: readonly Place[]): HintPoint[] => places.map((place) => ({ ...at(place), figure: true })).filter(({ x, y }) => !onPrint(view.print, x, y));
  const ground = (...places: readonly Place[]): HintPoint[] => places.map((place) => ({ ...at(place), figure: false }));
  const looser = (LOOSER - 1) / 2;
  const [start, end] = [at([-looser, -looser]), at([1 + looser, 1 + looser])];
  const box: Rect = [Math.max(0, start.x), Math.max(0, start.y), Math.min(view.width, end.x), Math.min(view.height, end.y)];
  const answers: Answer[] = [];
  for (const [points, within] of [
    [figure(MIDDLE), box],
    [[...figure(MIDDLE), ...ground(...UPPER_CORNERS)], box],
    [[...figure(MIDDLE, ...AROUND_MIDDLE), ...ground(...UPPER_CORNERS, ...LOWER_CORNERS)], null],
    [figure(MIDDLE, ...ALL_THE_WAY_DOWN), null],
  ] as const) if (within || points.some((point) => point.figure)) answers.push(await network.answer({ points, box: within, mask: null }));
  return seenAgain(network, chooseReading(answers, view), view, box);
}

/** What the network makes of its own mask, now as something it is told. */
export async function seenAgain(network: Asked, mask: Float32Array, view: FigureView, otherwise: Rect | null = null): Promise<Float32Array> {
  const [x, y] = rectCentre(view.framed);
  const points: HintPoint[] = figureAt(mask, x, y) && !onPrint(view.print, x, y) ? [{ x, y, figure: true }] : [];
  return settled(await network.answer({ points, box: boxAround(figureCells(mask, view)) ?? otherwise, mask: bounded(mask) }));
}

/** A "not this" so near the middle of the square, of its side, is about what lies there. */
const NEAR_MIDDLE = 0.15;
/** The box around the figure takes a stroke in with this much around it, in the network's pixels. */
const AROUND = 16;

/** The mask after the last of `strokes`, made on `before`. The middle of the square stays a hint as long as nothing speaks against it. */
export async function correctedMask(network: Asked, before: Float32Array, strokes: readonly Stroke[], view: FigureView): Promise<Float32Array> {
  const told = strokes.map((stroke) => hintPoints(stroke, view));
  const [x, y] = rectCentre(view.framed);
  const doubted = !figureAt(before, x, y)
    || told.flat().some((point) => !point.figure && Math.hypot(point.x - x, point.y - y) < rectWidth(view.framed) * NEAR_MIDDLE);
  const points = [...(doubted ? [] : [{ x, y, figure: true }]), ...told.flat()];
  const added = (told[told.length - 1] ?? []).filter(({ figure }) => figure);
  const box = added.reduce<Rect>(
    ([x0, y0, x1, y1], point) => [Math.min(x0, point.x - AROUND), Math.min(y0, point.y - AROUND), Math.max(x1, point.x + AROUND), Math.max(y1, point.y + AROUND)],
    boxAround(figureCells(before, view)) ?? [0, 0, view.width, view.height],
  );
  const once = settled(await network.answer({ points, box, mask: bounded(before) }));
  // A stroke far from what was found needs the second look: the first only begins to follow it.
  return settled(await network.answer({ points, box, mask: bounded(once) }));
}
