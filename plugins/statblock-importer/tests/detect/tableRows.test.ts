import { describe, expect, it } from 'vitest';
import { findTables, physicalRows } from '../../src/detect/tableRows';
import { tableRowOf } from '../../src/detect/tableRows';
import { readTableRow } from '../../src/textReader/align/tableReading';
import type { BookLine } from '../../src/detect/detectTypes';
import { FACES, LineBook } from '../support/bookLines';

/** A table whose every cell MuPDF hands out as its own line, as in table-row bestiaries. */
function cellLines(rows: readonly (readonly string[])[]): BookLine[] {
  const book = new LineBook();
  rows.forEach((row, at) => {
    row.forEach((cell, column) => {
      book.line([cell, at === 0 ? FACES.label : FACES.body]);
      const line = book.lines[book.lines.length - 1];
      if (line) book.lines[book.lines.length - 1] = { ...line, bbox: [50 + column * 60, 100 + at * 12, 50 + column * 60 + 40, 108 + at * 12], spans: line.spans.map((span) => ({ ...span, bbox: [50 + column * 60, 100 + at * 12, 50 + column * 60 + 40, 108 + at * 12] })) };
    });
  });
  return book.lines;
}

describe('table rows', () => {
  const lines = cellLines([
    ['Fen Beasts', 'HD', 'AC', 'Atk.', 'Dmg.', 'ML'],
    ['Mire Toad', '2', '12', '+2', '1d6', '7'],
    ['Reed Cat', '1', '13', '+1', '1d4', '8'],
  ]);

  it('rebuilds physical rows from cell lines', () => {
    expect(physicalRows(lines).map((row) => row.cells.length)).toEqual([6, 6, 6]);
  });

  it('reads each row under a statblock header as a record with labelled cells', () => {
    const [table] = findTables(lines, new Set(['hd', 'ac']));
    expect(table?.rows).toHaveLength(2);
    const row = table && table.rows[0] ? tableRowOf(table, table.rows[0]) : undefined;
    const reading = readTableRow({ id: 'p0:s0', key: 'k', name: 'Mire Toad', nameSpan: 'p0:s0', pages: [0], anchor: { page: 0, bbox: [0, 0, 0, 0] }, variant: 'v1', shape: 'table-row', nameLines: [], lines: [], ...(row ? { row } : {}), detection: { score: 1, reasons: [] } });
    expect(reading.pairs.map((pair) => [pair.label, pair.value])).toEqual([['hd', '2'], ['ac', '12'], ['atk', '+2'], ['dmg', '1d6'], ['ml', '7']]);
    expect(reading.tableTitle).toBe('Fen Beasts');
  });
});
