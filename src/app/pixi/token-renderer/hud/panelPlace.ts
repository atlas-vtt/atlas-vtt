import type { Box } from '../../../vision/polygonBounds';

/** A token near the panel's own: its art, and what hangs below it. */
export interface PanelNeighbour {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** The box of the name and bars under it; null for none. */
  readonly below: Box | null;
}

/** All in world units, from the middle of the panel's own token. */
export interface PanelPlaceInput {
  readonly radius: number;
  /** From the token's edge to the panel under it. */
  readonly clearance: number;
  /** What stands above the token (its rotate handle, its height), and beside it (its resize handles). */
  readonly reachUp: number;
  readonly reachSide: number;
  /** The panel with its wheels. */
  readonly halfWidth: number;
  readonly height: number;
  readonly neighbours: readonly PanelNeighbour[];
  /** How much taller the panel is once it stands away from its token: a row for its portrait where it has no name. */
  readonly header: number;
  /** What comes out to either side of it under the pointer (a wheel's buttons): the view has to hold that too. */
  readonly wings: number;
  /** What the view shows, less its margins. */
  readonly view: Box;
  /** World units per screen pixel. */
  readonly pixel: number;
  /** Above the token is taken (a tablet's bar of actions). */
  readonly keepBelow: boolean;
}

/** The weight of a covered piece by what it is part of: a face counts more than a bar, the view's edge most. */
const COST = { art: 3, below: 1.5, outside: 8 } as const;
/** What another side costs, in covered screen pixels, and a step along a side or away from the token, per pixel: under the token is where it is looked for. */
const BIAS = { above: 260, side: 620, slide: 3, away: 5 } as const;
/** What a panel keeps from the tokens around it, in screen pixels, and how far past them it may go to stand free. */
const CLEAR = 6;
const FARTHEST = 280;
/** What it keeps from those it went past: more, for it is not theirs. */
const CLEAR_PAST = 11;
/** How finely places along a side are tried, in screen pixels. */
const STEP = 12;

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));

/**
 * Where the panel opens, as the way its top middle moves from its usual place under the token: there
 * whenever nothing is in the way, else where it covers the least of the tokens around, along that
 * side, above the token or beside it, and past the whole crowd before it covers a face. Worked out
 * once as it opens: a panel that is read or pressed stands still.
 */
export function panelPlace(input: PanelPlaceInput): { x: number; y: number } {
  const { radius, clearance, reachUp, reachSide, halfWidth, height, neighbours, header, wings, view, pixel, keepBelow } = input;
  const area = pixel * pixel;
  const usual = radius + clearance;
  const gap = (CLEAR - 1) * pixel;
  const cost = (x: number, top: number, tall: number): number => {
    const box: Box = { minX: x - halfWidth, minY: top, maxX: x + halfWidth, maxY: top + tall };
    const roomy: Box = { minX: box.minX - gap, minY: box.minY - gap, maxX: box.maxX + gap, maxY: box.maxY + gap };
    let sum = 0;
    for (const { x: nx, y: ny, radius: r, below } of neighbours) {
      sum += COST.art * overlap(roomy, { minX: nx - r, minY: ny - r, maxX: nx + r, maxY: ny + r });
      if (below) sum += COST.below * overlap(box, below);
    }
    const spread: Box = { ...box, minX: box.minX - wings, maxX: box.maxX + wings };
    sum += COST.outside * (2 * (halfWidth + wings) * tall - overlap(spread, view));
    return sum / area;
  };
  let best = { x: 0, y: 0 };
  let least = cost(0, usual, height);
  if (least < 1) return best;
  const consider = (x: number, top: number, bias: number, tall = height): void => {
    if (bias >= least) return;
    const total = cost(x, top, tall) + bias;
    if (total >= least) return;
    least = total;
    best = { x, y: top - usual };
  };
  /** Tries every place along a side on which the panel still stands by its token. */
  const along = (limit: number, place: (slide: number, bias: number) => void): void => {
    for (let slide = 0; slide <= limit; slide += STEP * pixel) {
      const bias = (slide / pixel) * BIAS.slide;
      place(slide, bias);
      if (slide > 0) place(-slide, bias);
    }
  };
  /** How far from the token's middle a side of the panel may begin: at its token (`from`), or just past any of the others. */
  const starts = (from: number, past: (neighbour: PanelNeighbour) => number): number[] => {
    const distances = new Set([0]);
    for (const neighbour of neighbours) {
      const away = Math.ceil((past(neighbour) - from) / pixel) + CLEAR_PAST;
      if (away > 0 && away <= FARTHEST) distances.add(away);
    }
    return [...distances].sort((a, b) => a - b);
  };
  const tallAt = (away: number): number => (away > 0 ? height + header : height);
  const slides = Math.max(0, halfWidth + wings - radius / 2);
  for (const away of starts(usual, ({ y, radius: r, below }) => Math.max(y + r, below?.maxY ?? -Infinity))) {
    along(slides, (x, bias) => consider(x, usual + away * pixel, bias + away * BIAS.away, tallAt(away)));
  }
  if (!keepBelow) {
    const over = radius + reachUp;
    for (const away of starts(over, ({ y, radius: r }) => r - y)) {
      along(slides, (x, bias) => consider(x, -over - away * pixel - tallAt(away), bias + BIAS.above + away * BIAS.away, tallAt(away)));
    }
  }
  const aside = radius + reachSide + wings;
  for (const side of [1, -1]) {
    for (const away of starts(aside, ({ x, radius: r }) => side * x + r)) {
      along(height / 2, (y, bias) => consider(side * (aside + away * pixel + halfWidth), y - height / 2, bias + BIAS.side + away * BIAS.away, tallAt(away)));
    }
  }
  return best;
}

/** Whether a panel over `box`, seen from its token's middle, stands further from it than `near`: others may lie in between. */
export function panelStandsAway({ minX, minY, maxX, maxY }: Box, near: number): boolean {
  return Math.max(minX, -maxX, minY, -maxY) > near;
}
