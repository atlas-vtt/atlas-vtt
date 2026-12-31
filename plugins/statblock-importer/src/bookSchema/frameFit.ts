import type { BookLine } from '../detect/detectTypes';
import type { Rect } from '../geometry/rect';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import { endsSentence, textOf } from './printedLines';
import { wordsOf, type GlyphsOf, type Word } from './frameWords';

/**
 * Which words a roughly drawn frame means. A piece of a line belongs to it whole or not at all, by where most of it
 * stands; the frame's upper edge moves to the line its siblings begin with and its lower edge to the end of what it
 * cut into, both only as far as a hand slips. A frame whose edges the user set is left as it is.
 */

/** How far a hand slips, in shares of the part's size. */
const SLIP = 0.12;
/** An edge this far (pt) from a line was drawn beside it, not through it. */
const CLEAR = 3;
/** A gap this wide (em) parts two pieces of one line: a column's gutter, not a space. */
const PIECE_GAP_EM = 1.2;

interface Piece {
  readonly words: readonly Word[];
  readonly page: number;
  readonly region: number;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly look: string;
}

type Pieces = ReadonlyMap<number, readonly Piece[]>;

const middle = (piece: Piece): number => (piece.y0 + piece.y1) / 2;

function lookOf(words: readonly Word[]): string {
  const word = words.find((each) => /\p{L}/u.test(each.text)) ?? words[0];
  return word ? `${word.face}|${word.bold}|${word.italic}|${word.color}|${Math.round(word.size)}` : '';
}

function pieceOf(words: readonly Word[], line: BookLine): Piece {
  return {
    words, page: line.page, region: line.region, look: lookOf(words),
    x0: Math.min(...words.map((word) => word.x0)), x1: Math.max(...words.map((word) => word.x1)), y0: Math.min(...words.map((word) => word.y0)), y1: Math.max(...words.map((word) => word.y1)),
  };
}

/** The lines of the frames' pages cut at their wide gaps, page by page from the top. */
function piecesOf(lines: readonly BookLine[], pages: ReadonlySet<number>, glyphs: GlyphsOf): Pieces {
  const out = new Map<number, Piece[]>();
  for (const line of lines) {
    if (!pages.has(line.page)) continue;
    const own: Word[][] = [];
    for (const word of wordsOf(line, glyphs)) {
      const last = own.at(-1)?.at(-1);
      if (last && word.x0 - last.x1 <= PIECE_GAP_EM * Math.min(last.size, word.size)) own.at(-1)?.push(word);
      else own.push([word]);
    }
    out.set(line.page, [...(out.get(line.page) ?? []), ...own.map((words) => pieceOf(words, line))]);
  }
  for (const own of out.values()) own.sort((a, b) => middle(a) - middle(b));
  return out;
}

/** Set on its side, as a tab at the edge of a box: no line of the statblock's columns. */
const onItsSide = (piece: Piece): boolean => piece.y1 - piece.y0 > 2.5 * Math.max(...piece.words.map((word) => word.size));

const mostlyIn = (piece: Piece, [x0, , x1]: Rect): boolean => Math.min(piece.x1, x1) - Math.max(piece.x0, x0) >= 0.5 * (piece.x1 - piece.x0);

/**
 * The pieces that stand in the frame's columns: most of one inside, or all of it no further out than a hand slips. What
 * stands outside begins the next column of the page where its line goes on further out, or its region has nothing inside.
 */
function inColumns(pieces: readonly Piece[], rect: Rect, exact: boolean): Piece[] {
  const [x0, y0, x1, y1] = rect;
  if (exact) return pieces.filter((piece) => mostlyIn(piece, rect));
  const slip = SLIP * (x1 - x0);
  const regions = new Set(pieces.filter((piece) => middle(piece) >= y0 && middle(piece) <= y1 && mostlyIn(piece, rect)).map((piece) => piece.region));
  const near = (piece: Piece): boolean => piece.x0 >= x0 - slip && piece.x1 <= x1 + slip;
  const further = new Set(pieces.filter((piece) => !near(piece) && !mostlyIn(piece, rect)).map((piece) => piece.words[0]?.line));
  return pieces.filter((piece) => mostlyIn(piece, rect) || (near(piece) && !onItsSide(piece) && regions.has(piece.region) && !further.has(piece.words[0]?.line)));
}

interface Fit { readonly exact: boolean; /** The statblock's first part, which begins with its name. */ readonly first: boolean; readonly page: number; readonly rect: Rect; readonly column: readonly Piece[]; readonly slip: number }

const within = (fit: Fit): readonly Piece[] => fit.column.filter((piece) => middle(piece) >= fit.rect[1] && middle(piece) <= fit.rect[3]);

/** Looks that stand where the frames begin and hardly anywhere in them (how a kind sets its names, and what it prints over and under them), each with the frames it opens. */
type Heads = ReadonlyMap<string, number>;

function headLooks(fits: readonly Fit[]): Heads {
  const near = fits.map(({ column, rect, slip }) => new Set(column.filter((piece) => Math.abs(piece.y0 - rect[1]) <= slip).map((piece) => piece.look)));
  const inner = new Map<string, number>();
  for (const { column, rect, slip } of fits) for (const piece of column) if (piece.y0 > rect[1] + slip && middle(piece) < rect[3] - slip) inner.set(piece.look, (inner.get(piece.look) ?? 0) + 1);
  const heads = new Map<string, number>();
  for (const look of new Set(near.flatMap((own) => [...own]))) {
    const count = near.filter((own) => own.has(look)).length;
    if (count >= 2 && (inner.get(look) ?? 0) <= 0.25 * count) heads.set(look, count);
  }
  const opened = near.filter((own) => [...own].some((look) => heads.has(look))).length;
  return opened >= 0.6 * fits.length ? heads : new Map();
}

const sizeOf = (piece: Piece): number => Math.max(...piece.words.map((word) => word.size));

/** Whether the statblock begins with this line: it is larger than the one above, or stands further from it than from the one below. */
function opens(piece: Piece, column: readonly Piece[]): boolean {
  const above = column.findLast((other) => other.y1 <= middle(piece));
  const below = column.find((other) => other.y0 >= middle(piece));
  return !above || sizeOf(piece) > 1.05 * sizeOf(above) || !below || piece.y0 - above.y1 > 1.15 * (below.y0 - piece.y1);
}

/** The top of a large line the upper edge cuts through: the frame was meant to begin with it. */
function crossed(fit: Fit): number | null {
  const cut = fit.column.find((piece) => piece.y0 < fit.rect[1] && middle(piece) < fit.rect[1] && piece.y1 - fit.rect[1] > 0.2 * (piece.y1 - piece.y0));
  const below = within(fit)[0];
  return cut && below && sizeOf(cut) > 1.1 * sizeOf(below) ? cut.y0 : null;
}

/** One line goes on with the other: as close as the lines of a paragraph, and in one look. */
const follows = (above: Piece | undefined, below: Piece | undefined): boolean => above !== undefined && below !== undefined && above.look === below.look && below.y0 - above.y1 <= 0.6 * (below.y1 - below.y0);

/**
 * The first line that is whole in the frame, `null` for none. A line that goes on from text over the frame is that
 * text's, and one in another frame that one's.
 */
function firstWhole({ page, rect, column }: Fit, taken: readonly BoxPart[]): Piece | null {
  const [, top, , bottom] = rect;
  const isTaken = (piece: Piece): boolean => taken.some((part) => part.page === page && mostlyIn(piece, part.rect) && middle(piece) >= part.rect[1] && middle(piece) <= part.rect[3]);
  for (let at = column.findIndex((piece) => piece.y0 >= top - 0.5), over = column[at - 1]; at >= 0 && at < column.length; over = column[at++]) {
    const piece = column[at];
    if (!piece || piece.y1 > bottom) return null;
    if (!follows(over, piece) && !isTaken(piece)) return piece;
  }
  return null;
}

/** The upper edge: the line in reach that opens the siblings, with what the kind prints right over it. */
function topOf(fit: Fit, heads: Heads): number {
  const reach = fit.column.filter((piece) => heads.has(piece.look) && Math.abs(piece.y0 - fit.rect[1]) <= fit.slip);
  let top = [...reach].sort((a, b) => Math.abs(a.y0 - fit.rect[1]) - Math.abs(b.y0 - fit.rect[1]))[0];
  if (!top) return crossed(fit) ?? continued(fit, -1);
  const name = top;
  // A frame that holds the line whole and ends clear of what stands over it leaves that out on purpose.
  const isLeftOut = (piece: Piece): boolean => name.y0 >= fit.rect[1] && piece.y1 <= fit.rect[1] - CLEAR;
  for (const piece of [...reach].reverse()) {
    const usual = (heads.get(piece.look) ?? 0) >= 0.6 * (heads.get(top.look) ?? 0);
    // A sentence over the name is the text before the statblock.
    const sentence = piece.words.length >= 6 && sizeOf(top) > 1.1 * sizeOf(piece);
    if (usual && !sentence && !isLeftOut(piece) && piece.y0 < top.y0 && top.y0 - piece.y1 < 1.5 * (top.y1 - top.y0)) top = piece;
  }
  if (middle(top) > fit.rect[1] && !opens(top, fit.column)) return continued(fit, -1);
  return top.y0 - 0.3 * (top.y1 - top.y0);
}

/** The look most lines begin in. */
function usualLook(pieces: readonly Piece[]): string {
  const looks = Map.groupBy(pieces, (piece) => piece.look);
  return [...looks].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? '';
}

/** "Gear: rope": a line that opens with a label. */
const LABELLED = /^\p{Lu}[\p{L} ]{1,24}:\s/u;

/** From one line to the next inside a paragraph: the least most lines keep. */
function usualPitch(pieces: readonly Piece[]): number {
  const steps = pieces.slice(1).map((piece, at) => piece.y0 - (pieces[at]?.y0 ?? 0)).filter((step) => step > 2).sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 4)] ?? 0;
}

/** An edge that cuts into a paragraph moves to the paragraph's end: over lines as close and in the looks the frame holds. */
function continued(fit: Fit, way: 1 | -1, stop: Heads = new Map()): number {
  const inside = within(fit);
  const looks = new Set(inside.map((piece) => piece.look));
  const edge = way > 0 ? fit.rect[3] : fit.rect[1];
  const outside = fit.column.filter((piece) => (way > 0 ? middle(piece) > edge : middle(piece) < edge));
  const body = usualLook(inside);
  const pitch = usualPitch(inside);
  const labelled = inside.filter((piece) => LABELLED.test(textOf(piece.words))).length >= 3;
  let last = way > 0 ? inside.at(-1) : inside[0];
  let end = edge;
  for (const piece of way > 0 ? outside : [...outside].reverse()) {
    if (!last || Math.abs(middle(piece) - edge) > fit.slip) break;
    const gap = way > 0 ? piece.y0 - last.y1 : last.y0 - piece.y1;
    // What stands over the larger line a statblock begins with belongs to something else.
    if (way < 0 && fit.first && sizeOf(last) > 1.1 * sizeOf(piece)) break;
    if (gap > 0.6 * (piece.y1 - piece.y0) || !looks.has(piece.look) || stop.has(piece.look)) break;
    // A paragraph of plain text after a full stop is another one, unless it stands as close as the lines of one or has a label as the frame's lines do.
    if (way > 0 && piece.look === body && endsSentence(textOf(last.words)) && piece.y0 - last.y0 > 1.03 * pitch && !(labelled && LABELLED.test(textOf(piece.words)) && Math.abs(piece.x0 - last.x0) < 2)) break;
    end = way > 0 ? Math.max(end, piece.y1) : Math.min(end, piece.y0);
    last = piece;
  }
  return end;
}

/** A statblock's name is among its first lines. */
const OPENING = 3;

/** `opening`: the lines the statblock begins with, its name among them, which a line of a table may say again. */
function bottomOf(fit: Fit, heads: Heads, opening: readonly Piece[]): number {
  const least = 0.6 * Math.max(0, ...heads.values());
  const again = (piece: Piece): boolean => opening.some((line) => piece.look !== line.look && /\p{L}{2}/u.test(textOf(line.words)) && textOf(piece.words).toLowerCase().startsWith(textOf(line.words).toLowerCase()));
  // The next statblock's name inside the lower edge: this one ends over it.
  const next = within(fit).find((piece) => (heads.get(piece.look) ?? 0) >= least && heads.has(piece.look) && !again(piece) && piece.y0 > fit.rect[3] - fit.slip && piece.y0 > fit.rect[1] + fit.slip && opens(piece, fit.column));
  return next ? next.y0 - 0.1 : continued(fit, 1, heads);
}

/** The words each part of each frame means, book line by book line. */
export function wordsIn(lines: readonly BookLine[], frames: readonly { readonly parts: readonly BoxPart[]; readonly exact?: boolean }[], glyphs: GlyphsOf): Word[][][][] {
  const pages = new Set(frames.flatMap((frame) => frame.parts.map((part) => part.page)));
  const pieces = piecesOf(lines, pages, glyphs);
  const fits = frames.map(({ parts, exact = false }) => parts.map(({ page, rect }, part): Fit => ({ exact, first: part === 0, page, rect, slip: SLIP * (rect[3] - rect[1]), column: inColumns(pieces.get(page) ?? [], rect, exact) })));
  const most = Math.max(0, ...fits.map((own) => own.length));
  // The second part of a statblock (its next column, its table) may begin alike in all of them as well.
  const heads = Array.from({ length: most }, (_, part) => headLooks(fits.flatMap((own) => own[part] ?? [])));
  const names = heads[0] ?? new Map<string, number>();
  return fits.map((parts, at) => parts.map((fit, part) => {
    const others = frames.flatMap((frame, index) => (index === at ? [] : frame.parts));
    const top = fit.exact ? fit.rect[1] : Math.min(topOf(fit, heads[part] ?? names), firstWhole(fit, others)?.y0 ?? Infinity);
    const bottom = fit.exact ? fit.rect[3] : bottomOf(fit, names, parts.slice(0, 1).flatMap((first) => within(first).slice(0, OPENING)));
    const own = fit.column.filter((piece) => middle(piece) >= top && middle(piece) <= bottom);
    return [...Map.groupBy(own, (piece) => piece.words[0]?.line).values()].map((pieces) => pieces.flatMap((piece) => piece.words));
  }));
}
