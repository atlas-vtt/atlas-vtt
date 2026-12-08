import type { Point } from '../../types/visionTypes';
import type { Box } from '../../vision/polygonBounds';

/**
 * The most cells one box is filed in. A larger box (a giant token on a fine grid) is looked at by
 * every question instead, so it costs one test there and not a list entry in hundreds of cells.
 */
const MOST_CELLS = 64;
/** Farthest cell from zero, in columns or rows, that is counted: past it two cells could share a key. */
const MAX_CELL = 2 ** 24;

interface Span {
  readonly fromColumn: number;
  readonly fromRow: number;
  readonly toColumn: number;
  readonly toRow: number;
}

interface Entry<K> {
  readonly key: K;
  readonly box: Box;
  /** The cells it is filed in; null where it is filed in none, being loose or nowhere. */
  span: Span | null;
  /** Looked at by every question: too large for cells, or beyond where they are counted. */
  loose: boolean;
  /** The last question that found it, so a box filed in several cells is answered once. */
  seen: number;
}

const finite = (box: Box): boolean => Number.isFinite(box.minX) && Number.isFinite(box.minY) && Number.isFinite(box.maxX) && Number.isFinite(box.maxY);
const meets = (a: Box, b: Box): boolean => a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
const holds = (box: Box, { x, y }: Point): boolean => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
const sameSpan = (a: Span | null, b: Span | null): boolean =>
  a === b || (a !== null && b !== null && a.fromColumn === b.fromColumn && a.fromRow === b.fromRow && a.toColumn === b.toColumn && a.toRow === b.toRow);
const cellsOf = ({ fromColumn, fromRow, toColumn, toRow }: Span): number => (toColumn - fromColumn + 1) * (toRow - fromRow + 1);
/** A cell's key, exact for every counted cell: below 2^50, where a double still holds every whole number. */
const keyOf = (column: number, row: number): number => (column + MAX_CELL) * (2 * MAX_CELL) + (row + MAX_CELL);

/**
 * Boxes filed by the square cells of a grid, each under its key, so that the few touching a place
 * are found without looking at all of them, and a box that moves is filed again only where it
 * crosses into other cells. What the view's tokens, pins and markers are drawn or left out by and a
 * pointer finds them by. A box whose numbers are not all finite is kept and found by no question.
 */
export class BoxIndex<K> {
  private readonly entries = new Map<K, Entry<K>>();
  private readonly cells = new Map<number, Entry<K>[]>();
  private readonly loose = new Set<Entry<K>>();
  private question = 0;

  /** `cell` is the side of a cell in the boxes' units: about the size of a box, or a few. */
  constructor(private readonly cell: number) {
    if (!(cell > 0) || !Number.isFinite(cell)) throw new RangeError(`A cell needs a finite side above zero, not ${cell}`);
  }

  get size(): number {
    return this.entries.size;
  }

  has(key: K): boolean {
    return this.entries.has(key);
  }

  keys(): IterableIterator<K> {
    return this.entries.keys();
  }

  /** Files `key` at `box`, in place of where it was filed before. The box is copied. */
  set(key: K, box: Box): void {
    const span = this.spanOf(box);
    const loose = span === null ? finite(box) : cellsOf(span) > MOST_CELLS;
    const filed = loose ? null : span;
    const entry = this.entries.get(key);
    if (entry && entry.loose === loose && sameSpan(entry.span, filed)) {
      Object.assign(entry.box, box);
      return;
    }
    if (entry) this.unfile(entry);
    const next = entry ?? { key, box: { ...box }, span: null, loose: false, seen: 0 };
    if (entry) Object.assign(next.box, box);
    next.span = filed;
    next.loose = loose;
    this.file(next);
    this.entries.set(key, next);
  }

  delete(key: K): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.unfile(entry);
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
    this.cells.clear();
    this.loose.clear();
  }

  /** The keys whose boxes share a point with `box`, edges included, each once and in no set order. */
  touching(box: Box): K[] {
    const found: K[] = [];
    if (!finite(box) || this.entries.size === 0) return found;
    const question = ++this.question;
    const take = (entry: Entry<K>): void => {
      if (entry.seen === question) return;
      entry.seen = question;
      if (meets(entry.box, box)) found.push(entry.key);
    };
    const span = this.spanOf(box);
    // A box over more cells than are filled: every box is looked at once instead.
    if (span === null || cellsOf(span) > this.cells.size) {
      for (const entry of this.entries.values()) if (entry.span !== null || entry.loose) take(entry);
      return found;
    }
    for (let column = span.fromColumn; column <= span.toColumn; column++) {
      for (let row = span.fromRow; row <= span.toRow; row++) {
        const list = this.cells.get(keyOf(column, row));
        if (list) for (const entry of list) take(entry);
      }
    }
    for (const entry of this.loose) take(entry);
    return found;
  }

  /** The keys whose boxes hold `point`, edges included, in no set order. */
  at(point: Point): K[] {
    const found: K[] = [];
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return found;
    const column = Math.floor(point.x / this.cell);
    const row = Math.floor(point.y / this.cell);
    if (Math.abs(column) <= MAX_CELL && Math.abs(row) <= MAX_CELL) {
      for (const entry of this.cells.get(keyOf(column, row)) ?? []) if (holds(entry.box, point)) found.push(entry.key);
    } else {
      for (const entry of this.entries.values()) if (entry.span !== null && holds(entry.box, point)) found.push(entry.key);
    }
    for (const entry of this.loose) if (holds(entry.box, point)) found.push(entry.key);
    return found;
  }

  /** The cells `box` covers; null where its numbers are not finite or it reaches past the counted cells. */
  private spanOf(box: Box): Span | null {
    if (!finite(box)) return null;
    const span = {
      fromColumn: Math.floor(box.minX / this.cell),
      fromRow: Math.floor(box.minY / this.cell),
      toColumn: Math.floor(box.maxX / this.cell),
      toRow: Math.floor(box.maxY / this.cell),
    };
    const counted = (n: number): boolean => Math.abs(n) <= MAX_CELL;
    return counted(span.fromColumn) && counted(span.fromRow) && counted(span.toColumn) && counted(span.toRow) ? span : null;
  }

  private file(entry: Entry<K>): void {
    if (entry.loose) {
      this.loose.add(entry);
      return;
    }
    const span = entry.span;
    if (!span) return;
    for (let column = span.fromColumn; column <= span.toColumn; column++) {
      for (let row = span.fromRow; row <= span.toRow; row++) {
        const key = keyOf(column, row);
        const list = this.cells.get(key);
        if (list) list.push(entry);
        else this.cells.set(key, [entry]);
      }
    }
  }

  private unfile(entry: Entry<K>): void {
    if (entry.loose) {
      this.loose.delete(entry);
      return;
    }
    const span = entry.span;
    if (!span) return;
    for (let column = span.fromColumn; column <= span.toColumn; column++) {
      for (let row = span.fromRow; row <= span.toRow; row++) {
        const key = keyOf(column, row);
        const list = this.cells.get(key);
        if (!list) continue;
        const at = list.indexOf(entry);
        if (at < 0) continue;
        list[at] = list[list.length - 1]!;
        list.pop();
        if (list.length === 0) this.cells.delete(key);
      }
    }
  }
}
