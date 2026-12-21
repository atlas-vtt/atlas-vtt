import type { StatRecord, TableCell } from '../../detect/detectTypes';
import { normKey } from '../../detect/textNorm';
import type { LabelPair, RecordReading } from './readingTypes';

/**
 * A table row read as label pairs (§6.3 table rows): each cell under the header cell whose band
 * holds its centre, the first cell the name, the table's title a slot.
 */

function centre(cell: TableCell): number {
  return (cell.x0 + cell.x1) / 2;
}

export function readTableRow(record: StatRecord): RecordReading {
  const row = record.row;
  const header = row?.header ?? [];
  const pairs: LabelPair[] = [];
  for (const cell of row?.cells.slice(1) ?? []) {
    let best: TableCell | undefined;
    for (const head of header.slice(1)) if (!best || Math.abs(centre(head) - centre(cell)) < Math.abs(centre(best) - centre(cell))) best = head;
    if (!best || !cell.text.trim()) continue;
    const label = normKey(best.text);
    if (pairs.some((pair) => pair.label === label)) continue;
    pairs.push({ label, printed: best.text, value: cell.text, spans: cell.spans, ordinal: pairs.length, rare: false, beside: false });
  }
  return {
    record: record.id,
    name: record.name,
    nameSpans: [record.nameSpan],
    nameRest: '',
    slots: row?.title ? [{ look: 'table-title', nth: 0, place: 0, text: row.title, italic: false, spans: [], endHyphen: null }] : [],
    pairs,
    entries: [],
    free: [],
    heads: [],
    cells: [],
    columns: [],
    ...(row?.title ? { tableTitle: row.title } : {}),
  };
}
