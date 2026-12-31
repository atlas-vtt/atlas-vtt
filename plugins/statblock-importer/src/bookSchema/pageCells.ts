import type { Row, Word } from './frameWords';
import { lookOf } from './printedLines';
import { cellsOf, labelLike, TABLE_GAP_EM } from './rowCells';

/** The cells of a frame by where they stand: what is over, under and beside each other, measured from letter to letter. Pure. */

export interface PageCell {
  readonly words: readonly Word[];
  /** Its line of the frame. */
  readonly row: number;
  readonly x0: number;
  readonly x1: number;
  /** The letters' own top and foot: their boxes stand higher and lower. */
  readonly top: number;
  readonly foot: number;
  /** Nothing but numbers, dice or a dash; else a short name, or neither. */
  readonly kind: 'number' | 'name' | 'text';
}

const FIGURE = /^[([+\u2212\u2013-]*(?:\d[\d.,/]*(?:[dDwW]\d+)?|[dDwW]\d+)(?:[+\u2212\u2013-]\d+)?["'\u2019\u201d%*+)\]]*[.,;:]?$|^[\u2014\u2013\u2212+-]$/u;
/** Whether a word is a number, dice, a sign or a dash. */
export const isFigure = (word: Word): boolean => FIGURE.test(word.text);

function kindOf(words: readonly Word[]): PageCell['kind'] {
  if (words.every((word) => word.symbol || isFigure(word)) && words.some((word) => !word.symbol)) return 'number';
  return labelLike(words) ? 'name' : 'text';
}

export function cellOf(words: readonly Word[], row: number): PageCell {
  const height = (word: Word): number => word.y1 - word.y0;
  return {
    words, row, kind: kindOf(words),
    x0: Math.min(...words.map((word) => word.x0)), x1: Math.max(...words.map((word) => word.x1)),
    top: Math.min(...words.map((word) => word.y0 + 0.22 * height(word))), foot: Math.max(...words.map((word) => word.y1 - 0.2 * height(word))),
  };
}

/** The row's cells, a number apart from the name it stands beside. */
function cut(row: Row): Word[][] {
  return cellsOf(row, TABLE_GAP_EM).flatMap((cell) => cell.reduce<Word[][]>((out, word) => {
    const last = out.at(-1)?.at(-1);
    if (last && isFigure(last) === isFigure(word)) out.at(-1)?.push(word);
    else out.push([word]);
    return out;
  }, []));
}

export const lookOfCell = ({ words: [first] }: PageCell): string => (first ? `${lookOf(first)}|${Math.round(first.size)}` : '');

export const isOverlapping = (a: Pick<PageCell, 'x0' | 'x1'>, b: Pick<PageCell, 'x0' | 'x1'>): boolean => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0);
export const isBeside = (a: PageCell, b: PageCell): boolean => a.row === b.row || Math.min(a.foot, b.foot) - Math.max(a.top, b.top) > 0.3 * Math.min(a.foot - a.top, b.foot - b.top);

/** The cells of one statblock. */
export class PageCells {
  readonly all: readonly PageCell[];
  private readonly homes = new Map<Word, PageCell>();
  private readonly parts: readonly number[];

  constructor(rows: readonly Row[]) {
    this.all = rows.flatMap((row, at) => cut(row).map((words) => cellOf(words, at)));
    this.parts = rows.map((row) => row.part);
    for (const cell of this.all) for (const word of cell.words) this.homes.set(word, cell);
  }

  /** The cells these words stand in, each once. */
  holding(words: readonly Word[]): PageCell[] {
    return [...new Set(words.flatMap((word) => this.homes.get(word) ?? []))];
  }

  /** Set in two boxes, or on two pages: nothing says how they stand to each other. */
  isApart(a: PageCell, b: PageCell): boolean {
    return this.parts[a.row] !== this.parts[b.row];
  }

  private near(cell: PageCell, passes: (other: PageCell) => boolean, distance: (other: PageCell) => number): PageCell | null {
    let best: PageCell | null = null;
    for (const other of this.all) if (other !== cell && !this.isApart(cell, other) && passes(other) && (!best || distance(other) < distance(best))) best = other;
    return best;
  }

  /** The nearest cell over it that shares its column, and the nearest under it. */
  over(cell: PageCell): PageCell | null {
    return this.near(cell, (other) => isOverlapping(cell, other) && !isBeside(cell, other) && other.top < cell.top, (other) => cell.top - other.foot);
  }
  under(cell: PageCell): PageCell | null {
    return this.near(cell, (other) => isOverlapping(cell, other) && !isBeside(cell, other) && other.top > cell.top, (other) => other.top - cell.foot);
  }
  /** The nearest cell to the left of it on its line, and to the right. */
  left(cell: PageCell): PageCell | null {
    return this.near(cell, (other) => isBeside(cell, other) && (other.x0 + other.x1) / 2 < cell.x0, (other) => cell.x0 - other.x1);
  }
  right(cell: PageCell): PageCell | null {
    return this.near(cell, (other) => isBeside(cell, other) && (other.x0 + other.x1) / 2 > cell.x1, (other) => other.x0 - cell.x1);
  }
}
