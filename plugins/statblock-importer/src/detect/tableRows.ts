import type { BookLine, TableCell, TableRow } from './detectTypes';
import { MEANING_WORDS } from './meaningWords';
import { HAS_WORD, normKey, printed } from './textNorm';

/**
 * Statblocks as table rows (§6.3, spikes-reading §2 rule 9). MuPDF hands each cell out as its own
 * line, so physical rows are rebuilt by the lines' vertical centres. A header has at least four
 * cells, three of them recurring labels or meaning words of at most 14 characters; the rows below
 * it, to the next header, are records whose first cell (a word of three letters) is the name.
 */

/** Lines whose centres lie within this share of their size are one physical row. */
const ROW_TOLERANCE_EM = 0.4;
/** Spans further apart than this (em) are separate cells. */
const CELL_GAP_EM = 0.8;
const MIN_HEADER_CELLS = 4;
const MIN_HEADER_LABELS = 3;
const MAX_HEADER_CHARS = 14;

export interface PhysicalRow {
  readonly page: number;
  readonly y: number;
  /** Stream indices of its lines, left to right. */
  readonly lines: readonly number[];
  readonly cells: readonly TableCell[];
}

export interface FoundTable {
  readonly header: PhysicalRow;
  readonly rows: readonly PhysicalRow[];
  readonly title: string;
  readonly labels: readonly string[];
}

export function cellsOf(lines: readonly BookLine[]): TableCell[] {
  const spans = lines.flatMap((line) => line.spans).filter((span) => span.text.trim() && !span.symbol).sort((a, b) => a.bbox[0] - b.bbox[0]);
  const cells: { text: string; x0: number; x1: number; spans: TableCell['spans'][number][] }[] = [];
  for (const span of spans) {
    const last = cells[cells.length - 1];
    if (last && span.bbox[0] - last.x1 < CELL_GAP_EM * span.size) {
      last.text += (span.bbox[0] - last.x1 > 0.15 * span.size && !/\s$/.test(last.text) ? ' ' : '') + span.text;
      last.x1 = Math.max(last.x1, span.bbox[2]);
      last.spans.push(span.id);
    } else {
      cells.push({ text: span.text, x0: span.bbox[0], x1: span.bbox[2], spans: [span.id] });
    }
  }
  return cells.map((cell) => ({ ...cell, text: printed(cell.text) }));
}

export function physicalRows(lines: readonly BookLine[]): PhysicalRow[] {
  const byPage = new Map<number, BookLine[]>();
  for (const line of lines) byPage.set(line.page, [...(byPage.get(line.page) ?? []), line]);
  const rows: PhysicalRow[] = [];
  for (const [page, pageLines] of byPage) {
    const sorted = [...pageLines].sort((a, b) => (a.bbox[1] + a.bbox[3]) - (b.bbox[1] + b.bbox[3]));
    let current: { y: number; members: BookLine[] } | null = null;
    const groups: { y: number; members: BookLine[] }[] = [];
    for (const line of sorted) {
      const y = (line.bbox[1] + line.bbox[3]) / 2;
      if (current && Math.abs(y - current.y) < ROW_TOLERANCE_EM * line.size) current.members.push(line);
      else {
        current = { y, members: [line] };
        groups.push(current);
      }
    }
    for (const group of groups) {
      const members = [...group.members].sort((a, b) => a.bbox[0] - b.bbox[0]);
      rows.push({ page, y: group.y, lines: members.map((line) => line.index), cells: cellsOf(members) });
    }
  }
  return rows.sort((a, b) => a.page - b.page || a.y - b.y);
}

function headerHits(cells: readonly TableCell[], labels: ReadonlySet<string>): number {
  return cells.slice(1).filter((cell) => {
    const key = normKey(cell.text);
    return labels.has(key) || MEANING_WORDS.has(key);
  }).length;
}

export function findTables(lines: readonly BookLine[], labels: ReadonlySet<string>): FoundTable[] {
  const rows = physicalRows(lines);
  const tables: FoundTable[] = [];
  rows.forEach((header, at) => {
    const cells = header.cells;
    if (cells.length < MIN_HEADER_CELLS || headerHits(cells, labels) < MIN_HEADER_LABELS) return;
    if (cells.slice(1).some((cell) => normKey(cell.text).length > MAX_HEADER_CHARS)) return;
    const found: PhysicalRow[] = [];
    for (const row of rows.slice(at + 1)) {
      if (row.page !== header.page) break;
      if (headerHits(row.cells, labels) >= MIN_HEADER_LABELS) break;
      if (row.cells.length < cells.length - 2) {
        if (found.length) break;
        continue;
      }
      const first = row.cells[0]?.text ?? '';
      if (HAS_WORD.test(first) && !labels.has(normKey(first))) found.push(row);
    }
    if (found.length) {
      tables.push({ header, rows: found, title: cells[0]?.text ?? '', labels: cells.slice(1).map((cell) => normKey(cell.text)).filter(Boolean) });
    }
  });
  return tables;
}

export function tableRowOf(table: FoundTable, row: PhysicalRow): TableRow {
  return { title: table.title, header: table.header.cells, cells: row.cells };
}
