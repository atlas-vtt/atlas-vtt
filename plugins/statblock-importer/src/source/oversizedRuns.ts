/**
 * Repairs the boxes of words a scanned book's text layer sets far too large. Some programs that read a scan write
 * words at three or four times their printed size (the last word of every line, every cell of a table; the text is
 * invisible, so nothing shows it): their boxes then reach over the lines above and into the next column, and so does
 * a selection or a highlight laid on them. Where a word starts and the baseline it stands on are right, so it is put
 * back to size about that point.
 *
 * Only on a page where this is the rule, not the exception: a book set as a PDF has no such words, and a single
 * large letter (a raised initial) or a heading is left as it is.
 */

/** One line as it was read: per character its box (four numbers), its size and its baseline's height. */
export interface SizedLine {
  readonly text: string;
  boxes: number[];
  readonly sizes: readonly number[];
  readonly baselines: readonly number[];
  readonly horizontal: boolean;
}

/** A character this many times its line's usual size is too large for it. */
const OVERSIZED = 1.8;
/** A line of fewer characters says nothing about its usual size. */
const LEAST_CHARS = 4;
/** The pages this is the rule on: at least this many of its lines, and this share of them, show it. */
const LEAST_LINES = 3;
const LEAST_SHARE = 0.1;
/**
 * Where no line holds such a run (a table, each cell a line), lying over other lines' baselines alone tells the page:
 * more of its lines must do so, since a title page of a book set as a PDF may hold a few large words set close.
 */
const LEAST_LINES_OVER = 6;
const LEAST_SHARE_OVER = 0.3;
/** Baselines no further apart than this many points are one row's: cells of a table, the columns of a page. */
const ONE_ROW = 3;
/** A letter's size as a share of the room from its baseline to the one above, where the size itself is not to be had. */
const SIZE_OF_ROOM = 0.85;

type Box = readonly [number, number, number, number];

const middle = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** The size most of the line's letters have: the middle one of them, spaces left out. */
function usualSize(line: SizedLine): number {
  return middle(line.sizes.filter((size, at) => size > 0 && line.text[at]?.trim() !== ''));
}

function around(boxes: readonly number[]): Box {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < boxes.length; i += 4) {
    const bx0 = boxes[i]!;
    const by0 = boxes[i + 1]!;
    const bx1 = boxes[i + 2]!;
    const by1 = boxes[i + 3]!;
    if (bx0 < x0) x0 = bx0;
    if (by0 < y0) y0 = by0;
    if (bx1 > x1) x1 = bx1;
    if (by1 > y1) y1 = by1;
  }
  return [x0, y0, x1, y1];
}

/** The runs of characters too large for their line, as `[from, to)` among the line's characters. */
function oversizedRuns(line: SizedLine, usual: number): [number, number][] {
  const runs: [number, number][] = [];
  if (!line.horizontal || line.sizes.length < LEAST_CHARS || usual <= 0) return runs;
  let from = -1;
  for (let at = 0; at <= line.sizes.length; at++) {
    const large = at < line.sizes.length && (line.sizes[at] ?? 0) > usual * OVERSIZED;
    if (large && from < 0) from = at;
    if (!large && from >= 0) {
      runs.push([from, at]);
      from = -1;
    }
  }
  return runs;
}

/** Sets the characters `[from, to)` of `line` at `size`, about where the run starts on each one's baseline. */
function setAt(line: SizedLine, from: number, to: number, size: number): void {
  const start = line.boxes[from * 4] ?? 0;
  for (let char = from; char < to; char++) {
    const scale = size / (line.sizes[char] || size);
    const baseline = line.baselines[char] ?? 0;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.boxes.slice(char * 4, char * 4 + 4);
    line.boxes.splice(char * 4, 4, start + (x0 - start) * scale, baseline + (y0 - baseline) * scale, start + (x1 - start) * scale, baseline + (y1 - baseline) * scale);
  }
}

const enough = (held: number, of: number): boolean => held >= LEAST_LINES && held >= of * LEAST_SHARE;

/**
 * The room over each line that lies over another line's baseline, which no printed line does: from its own baseline
 * up to the nearest one inside its box, of a line it stands over or under; `null` for a line that lies over none.
 */
function roomOver(lines: readonly SizedLine[]): (number | null)[] {
  const boxes = lines.map((line) => around(line.boxes));
  const baselines = lines.map((line) => middle(line.baselines));
  return lines.map((line, at) => {
    if (!line.horizontal) return null;
    const [x0, y0, x1] = boxes[at] ?? [0, 0, 0, 0];
    const own = baselines[at] ?? 0;
    let nearest: number | null = null;
    lines.forEach((other, index) => {
      const [ox0, , ox1] = boxes[index] ?? [0, 0, 0, 0];
      const baseline = baselines[index] ?? 0;
      if (index === at || !other.horizontal || ox0 >= x1 || ox1 <= x0 || baseline <= y0 || baseline >= own - ONE_ROW) return;
      if (nearest === null || baseline > nearest) nearest = baseline;
    });
    return nearest === null ? null : own - nearest;
  });
}

/**
 * Puts the oversized words of `lines` back to size; `true` for each line it changed.
 *
 * First the runs too large for the line they stand in (a line's last word), to that line's own size. Then the lines
 * that still lie over another line's baseline (a word alone on its line, a table's cell): to the usual size of the
 * page's lines that lie over none, and never larger than the room up to that baseline allows.
 */
export function shrinkOversizedRuns(lines: readonly SizedLine[]): boolean[] {
  const changed = lines.map(() => false);
  const usual = lines.map(usualSize);
  const runs = lines.map((line, at) => oversizedRuns(line, usual[at] ?? 0));
  const judged = lines.flatMap((line, at) => (line.horizontal && line.sizes.length >= LEAST_CHARS ? [at] : []));
  // A run of one character may be a letter set large on purpose: it does not count towards the rule.
  const mixed = enough(runs.filter((each) => each.some(([from, to]) => to - from > 1)).length, judged.length);
  if (mixed) {
    lines.forEach((line, at) => {
      for (const [from, to] of runs[at] ?? []) setAt(line, from, to, usual[at] ?? 0);
      if ((runs[at] ?? []).length > 0) changed[at] = true;
    });
  }
  const room = roomOver(lines);
  const horizontal = lines.filter((line) => line.horizontal).length;
  // The page is such a scan already where the first step found its rule; else where lying over a baseline is one.
  const over = room.filter((each) => each !== null).length;
  if (!mixed && (over < LEAST_LINES_OVER || over < horizontal * LEAST_SHARE_OVER)) return changed;
  // The page's usual size, from the lines that lie over none: the others' sizes are what is in doubt.
  const sound = judged.filter((at) => room[at] === null);
  const body = sound.length >= LEAST_LINES ? middle(sound.map((at) => usual[at] ?? 0)) : Infinity;
  lines.forEach((line, at) => {
    const above = room[at];
    if (above === null || above === undefined) return;
    const size = Math.min(body, above * SIZE_OF_ROOM);
    // Only what is larger than that: a line of the right size under a tall neighbour stays.
    if ((usual[at] || Math.max(...line.sizes)) <= size * OVERSIZED) return;
    setAt(line, 0, line.sizes.length, size);
    changed[at] = true;
  });
  return changed;
}
