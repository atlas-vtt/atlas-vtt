import { rectCentre, rectWidth, type Rect } from '../../geometry/rect';
import { chooseReading } from './chooseReading';
import { boxAround, figureAt, figureCells, type ViewSize } from './gridMask';
import { boxWithMark, heldToMarks, hintPoints, type PlacedMark } from './marks';
import type { Answer, MaskDecoder } from './network/maskDecoder';
import type { HintPoint, Hints } from './network/hints';

/** The questions asked of the network for a square, and for a mark on what it found. Masks are logits (`gridMask.ts`). */

type Asked = Pick<MaskDecoder, 'answer'>;

/** The square is drawn by hand and the figure often reaches past it. */
const LOOSER = 1.12;
/** Just inside the corners of the square, where there is mostly ground; and the line down its middle, mostly figure. */
const CORNERS = [[0.03, 0.03], [0.97, 0.03], [0.03, 0.97], [0.97, 0.97]] as const;
const MIDLINE = [[0.5, 0.5], [0.5, 0.35], [0.5, 0.65]] as const;
/** The network was trained on masks of its own within these logits. */
const FURTHEST = 32;

const bounded = (logits: Float32Array): Float32Array => logits.map((logit) => Math.min(FURTHEST, Math.max(-FURTHEST, logit)));

/** The mask for hints that leave no doubt, with the finer mask of the same: each is wrong in other places. */
function settled({ sure, fine }: Answer): Float32Array {
  return fine.map((logit, cell) => logit + (sure[cell] ?? 0));
}

export async function firstMask(network: Asked, framed: Rect, view: ViewSize): Promise<Float32Array> {
  const [x0, y0, x1, y1] = framed;
  const within = (across: number, down: number): { x: number; y: number } => ({ x: x0 + (x1 - x0) * across, y: y0 + (y1 - y0) * down });
  const middle: HintPoint = { ...within(0.5, 0.5), figure: true };
  const looser = (LOOSER - 1) / 2;
  const start = within(-looser, -looser);
  const end = within(1 + looser, 1 + looser);
  const box: Rect = [Math.max(0, start.x), Math.max(0, start.y), Math.min(view.width, end.x), Math.min(view.height, end.y)];
  const byBox = await network.answer({ points: [middle], box, mask: null });
  const byPoints = await network.answer({
    points: [...MIDLINE.map(([across, down]) => ({ ...within(across, down), figure: true })), ...CORNERS.map(([across, down]) => ({ ...within(across, down), figure: false }))],
    box: null, mask: null,
  });
  const chosen = chooseReading([byBox, byPoints], framed, view);
  // The network looks again at what was chosen, now as something it is sure of.
  const hints: Hints = { points: figureAt(chosen, middle.x, middle.y) ? [middle] : [], box: boxAround(figureCells(chosen, view)) ?? box, mask: bounded(chosen) };
  return settled(await network.answer(hints));
}

/** A "not this" so near the middle of the square, of its side, is about what lies there. */
const NEAR_MIDDLE = 0.15;

/** The mask after the last of `marks`, made on `before`. The middle of the square stays a hint as long as nothing speaks against it. */
export async function markedMask(network: Asked, before: Float32Array, marks: readonly PlacedMark[], framed: Rect, view: ViewSize): Promise<Float32Array> {
  const last = marks[marks.length - 1];
  if (!last) return before;
  const [x, y] = rectCentre(framed);
  const doubted = !figureAt(before, x, y)
    || marks.some((mark) => !mark.figure && mark.points.some((point) => Math.hypot(point[0] - x, point[1] - y) < rectWidth(framed) * NEAR_MIDDLE));
  const points = [...(doubted ? [] : [{ x, y, figure: true }]), ...marks.flatMap(hintPoints)];
  const around = boxAround(figureCells(before, view)) ?? [0, 0, view.width, view.height];
  const box = boxWithMark(around, last);
  const once = settled(await network.answer({ points, box, mask: bounded(before) }));
  // Marks far from what was found need the second look: the first only begins to follow them.
  const twice = settled(await network.answer({ points, box, mask: bounded(once) }));
  return heldToMarks(twice, before, marks);
}
