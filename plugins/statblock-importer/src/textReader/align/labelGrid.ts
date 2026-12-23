import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { normKey } from '../../detect/textNorm';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { ScoreCells } from './readingTypes';

/**
 * A grid: a line of labels with a line of values right under it, each value in its label's column
 * ("STR DEX CON" over "15 (+2) 11 (+0) 16 (+3)"). The label line holds known labels only and the
 * value line values only (numbers, dice, a dash, each with a bracketed note), so a label line over
 * prose or a table header over its rows is no grid. Several values may share one span, so each
 * value's place is its characters' place in the span.
 */

export interface GridPair {
  readonly label: string;
  readonly printed: string;
  readonly value: string;
  readonly spans: readonly SpanId[];
}

export interface LabelGrid {
  /** `BookLine.index` of the label line and of the value line under it. */
  readonly labelLine: number;
  readonly valueLine: number;
  readonly pairs: readonly GridPair[];
}

interface Cell {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly spans: readonly SpanId[];
}

/** The value line starts no further below the label line than this share of the label line's height. */
const BELOW_LINES = 1.2;
const JOIN_GAP_EM = 0.15;
const VALUE = /(?:[+\-−–]?\d*d\d+(?:\s*[+\-−–]\s*\d+)?|[+\-−–]?\d+(?:[.,/]\d+)*%?)(?:\s*\([^)]*\))?|[—–-](?=\s|$)/gi;

function visible(line: BookLine): LineSpan[] {
  return line.spans.filter((span) => !span.symbol && span.text.trim());
}

/** The words or values of a line found by `pattern`, each placed by its characters inside its spans. */
function cellsOf(spans: readonly LineSpan[], pattern: RegExp): { cells: Cell[]; rest: string } {
  const places: { x: number; span: SpanId }[] = [];
  let text = '';
  let previous: LineSpan | null = null;
  for (const span of spans) {
    if (previous && span.bbox[0] - previous.bbox[2] > JOIN_GAP_EM * Math.min(previous.size, span.size)) {
      text += ' ';
      places.push({ x: (previous.bbox[2] + span.bbox[0]) / 2, span: span.id });
    }
    const width = (span.bbox[2] - span.bbox[0]) / Math.max(1, span.text.length);
    [...span.text].forEach((_, at) => places.push({ x: span.bbox[0] + width * (at + 0.5), span: span.id }));
    text += span.text;
    previous = span;
  }
  const cells: Cell[] = [];
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const end = start + match[0].length - 1;
    const own = places.slice(start, end + 1);
    cells.push({ text: match[0].trim(), x0: places[start]?.x ?? 0, x1: places[end]?.x ?? 0, spans: [...new Set(own.map((place) => place.span))] });
  }
  return { cells, rest: text.replace(pattern, ' ') };
}

/** The line's labels, where every run of it is a known label or a row of known one-word labels. */
function labelCells(line: BookLine, known: (key: string) => boolean): Cell[] | null {
  const cells: Cell[] = [];
  for (const span of visible(line)) {
    const bare = span.text.trim().replace(/:$/, '');
    if (known(normKey(bare))) {
      cells.push({ text: bare, x0: span.bbox[0], x1: span.bbox[2], spans: [span.id] });
      continue;
    }
    const words = cellsOf([span], /[^\s:]+/g).cells;
    if (!words.length || !words.every((word) => known(normKey(word.text)))) return null;
    cells.push(...words);
  }
  return cells.length >= 2 ? cells : null;
}

function centre(cell: Cell): number {
  return (cell.x0 + cell.x1) / 2;
}

/** Each value under the label whose column holds its centre; every label takes one value at least. */
function pairUp(labels: readonly Cell[], values: readonly Cell[]): GridPair[] | null {
  const sorted = [...labels].sort((a, b) => centre(a) - centre(b));
  const pitch = sorted.length > 1 ? (centre(sorted[sorted.length - 1]!) - centre(sorted[0]!)) / (sorted.length - 1) : 0;
  const under = sorted.map((): Cell[] => []);
  for (const value of values) {
    let best = -1;
    sorted.forEach((label, index) => {
      if (best < 0 || Math.abs(centre(label) - centre(value)) < Math.abs(centre(sorted[best]!) - centre(value))) best = index;
    });
    if (best < 0 || Math.abs(centre(sorted[best]!) - centre(value)) > pitch / 2 + (sorted[best]!.x1 - sorted[best]!.x0) / 2) return null;
    under[best]!.push(value);
  }
  if (under.some((own) => !own.length)) return null;
  return sorted.map((label, index) => {
    const own = under[index]!;
    return { label: normKey(label.text), printed: label.text, value: own.map((value) => value.text).join(' '), spans: [...label.spans, ...own.flatMap((value) => value.spans)] };
  });
}

/** The line closest under `line` on its page, overlapping it across. */
function lineUnder(line: BookLine, lines: readonly BookLine[]): BookLine | undefined {
  const height = line.bbox[3] - line.bbox[1];
  const below = lines.filter((other) => other.page === line.page && other !== line && other.bbox[1] >= line.bbox[3] - height / 2 && other.bbox[1] - line.bbox[3] <= height * BELOW_LINES && other.bbox[0] < line.bbox[2] && other.bbox[2] > line.bbox[0]);
  return below.sort((a, b) => a.bbox[1] - b.bbox[1])[0];
}

export function labelGrids(lines: readonly BookLine[], known: (key: string) => boolean): LabelGrid[] {
  const grids: LabelGrid[] = [];
  const used = new Set<number>();
  for (const line of lines) {
    if (used.has(line.index)) continue;
    const labels = labelCells(line, known);
    const under = labels ? lineUnder(line, lines) : undefined;
    if (!labels || !under || used.has(under.index)) continue;
    const values = cellsOf(visible(under), VALUE);
    if (!values.cells.length || !/^[\s,;|]*$/.test(values.rest)) continue;
    const pairs = pairUp(labels, values.cells);
    if (!pairs) continue;
    used.add(line.index).add(under.index);
    grids.push({ labelLine: line.index, valueLine: under.index, pairs });
  }
  return grids;
}

/** A grid's score labels as score cells, its numbers in order ("27 (+8)" is 27 and 8). */
export function gridScoreCells(grids: readonly LabelGrid[], scoreLabels: ReadonlySet<string>): ScoreCells[] {
  return grids.flatMap((grid) => grid.pairs).filter((pair) => scoreLabels.has(pair.label)).map((pair) => ({
    label: pair.label,
    numbers: (pair.value.match(/[+\-−–]?\d+/g) ?? []).map((number) => Number(number.replace(/[−–]/, '-'))),
    spans: pair.spans,
  }));
}
