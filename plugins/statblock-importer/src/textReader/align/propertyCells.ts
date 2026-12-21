import { joinSpans } from '../../detect/bookPages';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { inkOf, labelShaped } from '../../detect/labelCandidates';
import { normKey } from '../../detect/textNorm';
import type { ReadingRules } from './readingTypes';
import type { Segment } from './segments';

/** Wide gaps are cell boundaries, not the ordinary spaces inside a value. */
const CELL_GAP_EM = 0.65;
const NUMBER = '[+\\-−–]?(?:\\d*d\\d+|\\d+(?:[.,]\\d+)?(?:[–-]\\d+)?)[a-z%]*';
const AFTER = new RegExp(`^(.+?)\\s+(${NUMBER}(?:\\s+\\([^)]*\\))?|[–—−-])$`, 'i');
const BEFORE = new RegExp(`^(${NUMBER})\\s+(.+)$`, 'i');
/** Compact values can contain dice, modifiers, ranges, or a printed special/absent marker. */
export function compactValue(text: string): boolean {
  return /^(?:[+\-−–]?(?:\d*d\d+|\d+(?:\.\d+)?)(?:\b|[/%])|[–—-]$|special$)/i.test(text.trim());
}

function metricLabel(text: string): boolean {
  return labelShaped(text.replace(/,/g, '').replace(/^./, char => char.toUpperCase())) && !/[.:]$/.test(text);
}

function textOf(spans: readonly LineSpan[]): string {
  return joinSpans(spans).trim();
}

/** A metric set in one run, label and value in one font ("Head 7s", "hP 8"); a lone dash is the value "none" ("Morale –"). */
export function oneRunMetric(text: string): { readonly printed: string; readonly value: string } | null {
  const after = AFTER.exec(text), before = BEFORE.exec(text);
  const printed = after?.[1] ?? before?.[2];
  const value = after?.[2] ?? before?.[1];
  return printed && value && metricLabel(printed) ? { printed, value } : null;
}

function readCell(spans: readonly LineSpan[], rules: ReadingRules): Segment | null {
  const first = spans[0];
  if (!first) return null;
  const label = first.text.trim().replace(/:$/, '');
  const tail = spans.slice(1);
  const text = textOf(tail);
  if (metricLabel(label) && tail.length && tail.every((span, index) => inkOf(span) !== inkOf(first) || (index > 0 && /\bor\s*$/.test(tail[index - 1]!.text) && compactValue(tail[index + 1]?.text ?? ''))) && rules.labelInks.has(inkOf(first)) && compactValue(text)) {
    return { label: normKey(label), printed: label, text, spans: tail.map(span => span.id), rare: false };
  }
  // The PDF often puts each same-font metric in one span ("Head 7s"). A styled label with its
  // value in another ink is no such metric ("Senses" + " Passive Perception 10" is the label Senses).
  if (spans.some((span) => inkOf(span) !== inkOf(first))) return null;
  const metric = oneRunMetric(textOf(spans));
  return metric ? { label: normKey(metric.printed), printed: metric.printed, text: metric.value, spans: spans.map(span => span.id), rare: false, closed: true } : null;
}

/** A known label in the label ink with its compact value set apart from it in the next cell, nothing else on the line ("AC      18" in a box of defences). */
function labelApart(cells: readonly (readonly LineSpan[])[], rules: ReadingRules): Segment | null {
  const [label, value] = cells;
  const head = label?.[0];
  if (cells.length !== 2 || !head || !value || label.length !== 1) return null;
  const printed = head.text.trim();
  const text = textOf(value);
  return rules.labels.has(normKey(printed)) && rules.labelInks.has(inkOf(head)) && metricLabel(printed) && compactValue(text) && !/\s/.test(text)
    ? { label: normKey(printed), printed, text, spans: value.map((span) => span.id), rare: false }
    : null;
}

/** A row of spatially separated metrics, or a standalone styled metric in the stat-label ink. */
export function propertyCells(line: Pick<BookLine, 'spans'>, rules: ReadingRules): Segment[] | null {
  const cells: LineSpan[][] = [];
  const visible = line.spans.filter(span => !span.symbol && span.text.trim());
  const metricRow = visible.filter(span => rules.labels.has(normKey(span.text)) && rules.labelInks.has(inkOf(span)) && !span.text.trim().endsWith(':')).length >= 2;
  for (const span of visible) {
    const cell = cells[cells.length - 1], previous = cell?.[cell.length - 1];
    const nextLabel = metricRow && previous && inkOf(previous) !== inkOf(span) && rules.labelInks.has(inkOf(span)) && metricLabel(span.text.trim()) && !/\bor\s*$/.test(previous.text);
    if (!previous || nextLabel || span.bbox[0] - previous.bbox[2] >= CELL_GAP_EM * Math.min(span.size, previous.size)) cells.push([span]);
    else cell.push(span);
  }
  const parts = cells.map(cell => readCell(cell, rules));
  if (cells.length === 1) {
    const first = cells[0]?.[0];
    // A standalone same-font metric needs separate styling (for example an italic bounty row).
    return first && parts[0] && ((cells[0]!.length > 1 && rules.labelInks.has(inkOf(first)) && compactValue(parts[0].text)) || first.italic) ? [parts[0]] : null;
  }
  const apart = labelApart(cells, rules);
  if (apart) return [apart];
  if (parts.filter(Boolean).length < 2) return null;
  // Keep a value-less styled cell ("No armor") as unclassified text, never append it to Morale.
  if (parts.some((part, index) => !part && !cells[index]!.every(span => rules.labelInks.has(inkOf(span)) && metricLabel(span.text.trim())))) return null;
  return parts.map((part, index) => {
    if (part) return part;
    const cell = cells[index]!, text = textOf(cell);
    // A known label that ends the row names the value the next line opens with ("…, MV" / "near, S +2").
    if (index === cells.length - 1 && cell.length === 1 && rules.labels.has(normKey(text))) return { label: normKey(text), printed: text, text: '', spans: [], rare: false };
    return { label: '_rest', printed: '', text, spans: cell.map(span => span.id), rare: false };
  });
}
