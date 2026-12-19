import { propertyCells } from './propertyCells';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { inkOf, labelShaped, stripBullet } from '../../detect/labelCandidates';
import { normKey } from '../../detect/textNorm';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { ReadingRules } from './readingTypes';

/**
 * A line cut at its labels (spikes-reading §3): a recurring label in the book's label ink, a rare
 * label (styled, label ink, ending in a colon, at most four words, not lower case), or a known
 * label written "Label:" inside unstyled text. Stat lines set in one font are cut at the words
 * beside their numbers instead (`besidePairs`).
 */

export interface Segment {
  readonly label: string | null;
  readonly printed: string;
  readonly text: string;
  readonly spans: readonly SpanId[];
  readonly rare: boolean;
  /** The ink its label is set in, where the line's labels are styled runs. */
  readonly ink?: string;
  /** Its label and value were one run ("hP 8", "Morale –"): the text after it is no part of its value. */
  readonly closed?: boolean;
}

/** Separators around a value read beside its label: commas, semicolons, bars, middle dots, bullets. */
const VALUE_EDGES = /^[\s,;:|\u00b7\u2022]+|[\s,;|\u00b7\u2022]+$/g;

/** A gap wider than this (em) between two spans is a word space (as `joinSpans`). */
const JOIN_GAP_EM = 0.15;

const COLON_LABEL = /^\s*([A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f'\u2019&/ ()-]{0,40}?):\s*(.*)$/;

function nextVisible(spans: readonly LineSpan[], index: number): LineSpan | undefined {
  return spans.slice(index + 1).find((span) => span.text.trim() && !span.symbol);
}

/**
 * The ink of the record's stat lines, once it has read one (a line with two labels or more). After
 * it, a single label in another ink opening a line names an entry, not a value: a
 * trait's name below the coloured stat lines, while the bold write-up fields above them stay
 * labels (spikes-reading §3: "after the last stat line, Name: runs are entries").
 */
export interface LabelInk {
  value: string | null;
  /** Where the record's stat lines start, once it has read one: a line starting further in is a value's wrapped next line. */
  margin?: number | undefined;
  /** The record's entries have begun: what follows is traits and prose, no stat line. */
  entries?: boolean;
}

/** A line starts at the stat lines' margin within this share of its text size. */
const MARGIN_EM = 0.25;
/** A label's value starts within this share of its text size after it; further off it is the next cell of a table. */
const CELL_GAP_EM = 1.5;

interface Draft {
  label: string | null;
  printed: string;
  text: string;
  spans: SpanId[];
  rare: boolean;
  ink: string;
}

/** Where a line's text starts. */
function startOf(line: Pick<BookLine, 'spans'>): number | undefined {
  return line.spans.find((span) => !span.symbol && span.text.trim() !== '')?.bbox[0];
}

function labelRuns(line: Pick<BookLine, 'spans'>, rules: ReadingRules, stat: LabelInk): Draft[] {
  const statInk = stat.value;
  const segments: Draft[] = [];
  let current: Draft = { label: null, printed: '', text: '', spans: [], rare: false, ink: '' };
  line.spans.forEach((span, index) => {
    if (span.symbol) return;
    const bare = stripBullet(span.text);
    const key = normKey(bare.replace(/:$/, ''));
    const next = nextVisible(line.spans, index);
    const ink = inkOf(span);
    const inLabelInk = !rules.labelInks.size || rules.labelInks.has(ink);
    // A label ending its line names a value on the next line: only with a colon, or among other labels
    // ("… MV near, S" / "+2, D +2"); a lone "FEATURES" is a heading.
    // A label is followed by its value, never by a list's comma or a closing bracket ("Landshark, Sandwyrm").
    const listed = next !== undefined && /^\s*[,;)]/.test(next.text);
    // So does one in the record's stat ink that ends a line after a comma: the next item of a stat
    // line's list ("… +2 (1d6), MV" / "near, S +2"), where a name listed in bold is none.
    const listEnd = statInk !== null && ink === statInk && /[,;|]\s*$/.test(current.text);
    const styled = listed ? false : next ? ink !== inkOf(next) : rules.labels.has(key) && inLabelInk && (bare.endsWith(':') || segments.some((segment) => segment.label !== null) || current.label !== null || listEnd);
    // A styled word inside a running sentence (after a word in lower case, or any word when it is
    // set in italics), without a colon or a number after it, is emphasis ("Can cast Sleep and
    // Masquerade", "Ignore the Morale rule", "An Arcane Longsword"), however often the book sets it so.
    const afterWord = /(?:^|\s)\p{Ll}[\p{L}'\u2019-]*\s*$/u.test(current.text) || (span.italic && !span.bold && /\p{L}\s*$/u.test(current.text));
    const inWords = !bare.endsWith(':') && afterWord && !/^\s*[:+\-\u2212\u2013]?\s*\p{L}?\d/u.test(next?.text ?? '');
    // A label a field order added names a field only where a stat line can stand: opening a line at the stat lines'
    // margin, before the entries begin, its value right after it, and never where a full stop ends it or a full stop or
    // a bracket begins what follows. A trait named like a field ("Immunities." or "Gear" "(1/Day)."), a field's word set
    // bold inside a value or opening its wrapped next line, and a table's row stay what they are.
    const opensLine = !line.spans.slice(0, index).some((before) => !before.symbol && before.text.trim() !== '');
    const atMargin = stat.margin === undefined || span.bbox[0] <= stat.margin + MARGIN_EM * span.size;
    const nearValue = !next || next.bbox[0] - span.bbox[2] <= CELL_GAP_EM * span.size;
    const ordered = rules.orderLabels?.has(key) === true && opensLine && atMargin && nearValue && stat.entries !== true && !/\.\s*$/.test(bare) && !/^\s*[.(]/.test(next?.text ?? '');
    const named = rules.labels.has(key) || ordered;
    // A word set apart and followed by a note in brackets and a full stop names an entry ("Gear" "(1/Day). It …"), whatever it is elsewhere.
    const entryName = /^\s*\([^()]{1,24}\)\s*[.:]/.test(next?.text ?? '');
    const known = Boolean(key) && named && styled && inLabelInk && !inWords && !entryName;
    const rare = !known && styled && inLabelInk && bare.endsWith(':') && labelShaped(bare) && !/^\p{Ll}/u.test(bare) && rules.labelInks.size > 0;
    if (known || rare) {
      if (current.label !== null || current.text.trim()) segments.push(current);
      current = { label: key, printed: bare.replace(/:$/, '').trim(), text: '', spans: [], rare, ink };
      return;
    }
    current.text += spaced(line.spans, index, current.text) + span.text;
    current.spans.push(span.id);
  });
  segments.push(current);
  return segments;
}

/** The space a value needs before span `index`: its ink is apart from the span before and neither brings one. */
function spaced(spans: readonly LineSpan[], index: number, text: string): string {
  const span = spans[index];
  const previous = spans.slice(0, index).reverse().find((candidate) => !candidate.symbol && candidate.text.trim());
  if (!span || !previous || !text || /\s$/.test(text) || /^\s/.test(span.text)) return '';
  return span.bbox[0] - previous.bbox[2] > JOIN_GAP_EM * Math.min(previous.size, span.size) ? ' ' : '';
}

export function segmentLine(line: Pick<BookLine, 'spans'>, rules: ReadingRules, statInk: LabelInk = { value: null }): Segment[] {
  const cells = propertyCells(line, rules);
  const labelSpan = (cell: Segment): LineSpan | undefined => line.spans.find((span) => !span.symbol && cell.label === normKey(span.text.trim().replace(/:$/, '')));
  // Once the stat ink is known, a lone "Name: +2 …" in another ink names an entry whose text opens
  // with a number ("Warded: +2 to saves"), not a metric.
  const lone = cells?.length === 1 ? labelSpan(cells[0]!) : undefined;
  const foreign = statInk.value !== null && lone !== undefined && inkOf(lone) !== statInk.value;
  if (cells && !foreign) {
    // A row of metric cells is a stat line like any other: its label ink is the record's stat ink.
    if (statInk.value === null && cells.filter((cell) => cell.label !== null && cell.label !== '_rest').length >= 2) {
      const first = cells.map(labelSpan).find((span) => span !== undefined);
      if (first) [statInk.value, statInk.margin] = [inkOf(first), startOf(line)];
    }
    const inked = cells.map((cell): Segment => {
      const span = labelSpan(cell);
      return span ? { ...cell, ink: inkOf(span) } : cell;
    });
    return statInk.value === null ? inked : inked.flatMap((cell) => unstyledLabels(cell, rules));
  }
  let segments = labelRuns(line, rules, statInk);
  const labelled = segments.filter((segment) => segment.label !== null);
  if (statInk.value !== null && labelled.some((segment) => segment.ink !== statInk.value)) {
    // After the stat lines, a label in another ink is part of the text ("Success:" inside an action).
    segments = mergeForeign(segments, statInk.value);
  } else if (statInk.value === null && labelled.length >= 2 && labelled[0]) {
    [statInk.value, statInk.margin] = [labelled[0].ink, startOf(line)];
  }
  // "AC: 13" set in one font: a known label written with a colon, in books whose labels are not styled.
  if (rules.labelInks.size) return statInk.value !== null && labelled.length ? segments.flatMap((segment) => unstyledLabels(segment, rules)) : segments;
  return segments.flatMap((segment): Segment[] => {
    if (segment.label !== null) return [segment];
    const colon = COLON_LABEL.exec(stripBullet(segment.text));
    const key = colon?.[1] ? normKey(colon[1]) : '';
    if (colon && rules.labels.has(key)) return [{ label: key, printed: (colon[1] ?? '').trim(), text: colon[2] ?? '', spans: segment.spans, rare: false }];
    return [segment];
  });
}

/** A label in capitals after a comma, before a number or one capital: "…, I -2", "…, AL N", "…, ATK 2 claw". */
const UNSTYLED_LABEL = /([,;]\s+)(\p{Lu}{1,4})\s+(?=[+\-\u2212\d]|\p{Lu}(?:[,;]|\s|$))/gu;

/**
 * A stat line's value cut at the labels the book forgot to style: in a list of styled labels one
 * is now and then set in the text's own ink ("C +1, I -2, W +1"), and would stay in the value
 * before it. Only a known label in capitals after a comma counts.
 */
function unstyledLabels<T extends Segment>(segment: T, rules: ReadingRules): T[] {
  if (segment.label === null || segment.label === '_rest') return [segment];
  const out: T[] = [];
  let current = segment;
  let from = 0;
  for (const match of segment.text.matchAll(UNSTYLED_LABEL)) {
    const key = normKey(match[2] ?? '');
    if (!rules.labels.has(key) || key === current.label) continue;
    const at = match.index + (match[1] ?? '').length;
    out.push({ ...current, text: segment.text.slice(from, at) });
    from = at + (match[2] ?? '').length;
    current = { ...segment, label: key, printed: match[2] ?? '', rare: false };
  }
  out.push({ ...current, text: segment.text.slice(from) });
  return out;
}

/** Turns labels in another ink than the stat lines' back into the text they open. */
function mergeForeign(segments: readonly Draft[], ink: string): Draft[] {
  const out: Draft[] = [];
  for (const segment of segments) {
    const previous = out[out.length - 1];
    if (segment.label !== null && segment.ink !== ink) {
      const text = `${segment.printed}: ${segment.text}`;
      if (previous) {
        previous.text += ` ${text}`;
        previous.spans.push(...segment.spans);
      } else out.push({ ...segment, label: null, printed: '', text, rare: false });
      continue;
    }
    out.push({ ...segment, spans: [...segment.spans] });
  }
  return out;
}

export interface BesidePair {
  readonly label: string;
  /** The label as printed ("STR"). */
  readonly printed: string;
  readonly value: string;
}

/** "12 HP, 4 STR, bite (d10)" (value before) or "AC 13 HD 3" (value after) as pairs; `_rest` holds the rest. */
export function besidePairs(text: string, rules: ReadingRules): BesidePair[] {
  const out: BesidePair[] = [];
  const words = new Set([...rules.beside, ...rules.scoreLabels]);
  if (rules.side === 'before') {
    const rest: string[] = [];
    for (const part of text.split(/,(?![^()]*\))/)) {
      const match = /^\s*([+\-\u2212\u2013]?\d+(?:\/\d+)?)\s*([A-Za-z]{1,12})\s*$/.exec(part);
      if (match?.[2] && words.has(match[2].toLowerCase())) out.push({ label: match[2].toLowerCase(), printed: match[2], value: match[1] ?? '' });
      else if (part.trim()) rest.push(part.trim());
    }
    if (out.length >= 2 && rest.length) out.push({ label: '_rest', printed: '_rest', value: rest.join(', ') });
    return out;
  }
  // A word is a label only right before a number ("AC 13", "Hit Points 18"); "bony claws." is prose.
  const alternatives = [...words].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
  if (!alternatives.length) return out;
  const pattern = new RegExp(`\\b(${alternatives.join('|')})\\b(?=\\s*[+\\-\u2212\u2013]?\\d)`, 'gi');
  const tokens = [...text.matchAll(pattern)];
  tokens.forEach((match, index) => {
    const start = (match.index ?? 0) + (match[0]?.length ?? 0);
    const end = tokens[index + 1]?.index ?? text.length;
    const value = text.slice(start, end).replace(VALUE_EDGES, '');
    if (value) out.push({ label: (match[1] ?? '').toLowerCase().replace(/\s+/g, ' '), printed: (match[1] ?? '').replace(/\s+/g, ' '), value });
  });
  return out;
}
