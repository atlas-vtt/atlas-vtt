import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import type { Flow } from './frameColumns';
import { rowOf, type Row, type Word } from './frameWords';
import type { TableCells } from './headedTables';
import { cellsOf, labelLike, nearestLabel, spanOf, stackedCells, TABLE_GAP_EM } from './rowCells';

/**
 * Statblocks that are the lines of one printed table, or its columns: each is framed with the same part of the page,
 * the names of the columns above them or of the lines beside them. That part labels the rest, place by place.
 */

const same = (a: BoxPart, b: BoxPart): boolean => a.page === b.page && a.rect.every((side, at) => Math.abs(side - (b.rect[at] ?? 0)) <= 2);

/** The part each statblock has in common with another, or else the one that holds nothing but names; -1 where it has neither. */
export function legendParts(frames: readonly { readonly parts: readonly BoxPart[] }[], rows: readonly (readonly Row[])[]): number[] {
  return frames.map(({ parts }, at) => {
    if (parts.length < 2) return -1;
    const shared = parts.findIndex((part) => frames.some((other, index) => index !== at && other.parts.length > 1 && other.parts.some((own) => same(own, part))));
    return shared >= 0 ? shared : parts.findIndex((_, part) => onlyNames((rows[at] ?? []).filter((row) => row.part === part)));
  });
}

const onlyNames = (rows: readonly Row[]): boolean => {
  const cells = rows.flatMap((row) => cellsOf(row, TABLE_GAP_EM));
  return cells.length >= 3 && cells.every(labelLike);
};

const heightOf = (words: readonly Word[]): [y0: number, y1: number] => [Math.min(...words.map((word) => word.y0)), Math.max(...words.map((word) => word.y1))];

/** A cell that ran into the next one: cut where a word stands right under the beginning of a label. */
function splitUnder(cell: readonly Word[], labels: readonly (readonly Word[])[]): Word[][] {
  const starts = labels.map((label) => spanOf(label)[0]);
  const out: Word[][] = [];
  for (const word of cell) {
    const first = out[0]?.[0];
    const under = first !== undefined && word.x0 > first.x0 + word.size && starts.some((start) => Math.abs(start - word.x0) < 0.3 * word.size);
    if (out.length === 0 || under) out.push([word]);
    else out.at(-1)?.push(word);
  }
  return out;
}


/** One line of the table under its head. The first cell is the statblock's name. */
function asLine(legend: readonly Row[], own: readonly Row[]): Flow[] | null {
  const labels = stackedCells(legend);
  const [name, ...cells] = stackedCells(own).flatMap((cell) => splitUnder(cell, labels));
  if (!name || labels.length < 3 || cells.length < 2 || cells.length > labels.length) return null;
  const inOrder = cells.length === labels.length - 1;
  const values = labels.map((): Word[] => []);
  cells.forEach((cell, index) => values[inOrder ? index + 1 : nearestLabel(labels, cell)]?.push(...cell));
  // "1 Honcho" under "Model": how many there are stands before the name, and the head of the column is that number's label.
  const counted = name.length > 1 && /^\d+(?:[-\u2013]\d+)?[+x\u00d7]?$/.test(name[0]?.text ?? '');
  const head = labels[0] ? [{ label: labels[0], value: counted ? name.slice(0, 1) : [], sure: true }] : [];
  return tableOf(counted ? name.slice(1) : name, [...head, ...labels.slice(1).map((label, index) => ({ label, value: values[index + 1] ?? [], sure: true }))], legend);
}

/** One column of the table beside the names of its lines. What stands over the first of them is the statblock's name. */
function asColumn(legend: readonly Row[], own: readonly Row[]): Flow[] | null {
  const labels = legend.map((row) => row.words);
  const middle = (row: Row): number => (row.y0 + row.y1) / 2;
  const [name, ...rows] = own;
  const first = legend[0];
  if (!name || !first || labels.length < 3 || middle(name) >= first.y0 + 0.2 * (first.y1 - first.y0)) return null;
  const values = labels.map((): Word[] => []);
  for (const row of rows) {
    const at = legend.reduce((best, label, index) => (Math.abs(middle(label) - middle(row)) < Math.abs(middle(legend[best] as Row) - middle(row)) ? index : best), 0);
    values[at]?.push(...row.words);
  }
  return tableOf(name.words, labels.map((label, index) => ({ label, value: values[index] ?? [], sure: true })), legend);
}

function tableOf(name: readonly Word[], cells: readonly TableCells[], legend: readonly Row[]): Flow[] | null {
  const [row] = legend;
  const filled = cells.filter((cell, at) => cell.value.length > 0 || at === 0);
  if (!row || filled.length < 2) return null;
  // A name set on two lines of its cell reads on, whatever stands further left.
  const title = { ...rowOf(row.part, name), words: name };
  return [{ kind: 'rows', rows: [title], right: title.x1 }, { kind: 'table', cells: filled, row }];
}

type Way = 'line' | 'column' | null;

/** Whether the part stands under the legend as a line of its table, or beside it as a column. */
function wayOf(legend: readonly Row[], own: readonly Row[]): Way {
  const [a, b] = [legend.flatMap((row) => row.words), own.flatMap((row) => row.words)];
  if (a.length === 0 || b.length === 0) return null;
  const [[ax0, ax1], [bx0, bx1], [ay0, ay1], [by0, by1]] = [spanOf(a), spanOf(b), heightOf(a), heightOf(b)];
  const [across, down] = [Math.min(ax1, bx1) - Math.max(ax0, bx0), Math.min(ay1, by1) - Math.max(ay0, by0)];
  if (across > 0.5 * Math.min(ax1 - ax0, bx1 - bx0) && down <= 0) return 'line';
  return down > 0.5 * Math.min(ay1 - ay0, by1 - by0) && across <= 0 ? 'column' : null;
}

/** The statblock read as a line or a column of the table its shared part labels, its further parts as they stand; null where the two do not fit together. */
export function legendFlows(rows: readonly Row[], legend: number, read: (rows: readonly Row[]) => Flow[]): Flow[] | null {
  const labels = rows.filter((row) => row.part === legend);
  for (const part of new Set(rows.map((row) => row.part))) {
    if (part === legend) continue;
    const own = rows.filter((row) => row.part === part);
    const way = wayOf(labels, own);
    const flows = way === 'line' ? asLine(labels, own) : way === 'column' ? asColumn(labels, own) : null;
    if (flows) return [...flows, ...read(rows.filter((row) => row.part !== legend && row.part !== part))];
  }
  return null;
}
