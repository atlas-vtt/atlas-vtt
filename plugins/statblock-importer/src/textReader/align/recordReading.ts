import type { BookLine, LineSpan, StatRecord } from '../../detect/detectTypes';
import { stripBullet } from '../../detect/labelCandidates';
import { nameLike, normKey, printed } from '../../detect/textNorm';
import type { SpanId } from '../../pipeline/analysisTypes';
import { chipsOf } from './chips';
import { buildParagraphs, entryKey, joinLines, toneOf, type Paragraph } from './paragraphs';
import type { EntryRead, FreeText, LabelPair, ReadingRules, RecordReading, SlotLine } from './readingTypes';
import { withRecordInks } from './recordInks';
import { scoreCells } from './scoreCells';
import { gridScoreCells, labelGrids } from './labelGrid';
import { besidePairs } from './segments';
import { recordColumns } from './recordColumns';
import { withRaisedSpans } from './spanLines';
import { LIST_ITEM } from '../../scanJob/bookText';

/**
 * A record read into slots, label pairs, entries and free text (spikes-reading §3): paragraphs in
 * three zones, slots before the first stat line, stat lines, and the body after the first section
 * head or entry. Text continuing a label's value joins it; text after an entry joins the entry.
 */

function spansOf(paragraph: Paragraph): SpanId[] {
  return paragraph.lines.flatMap((entry) => entry.line.spans.map((span) => span.id));
}

/** The ink of a stat paragraph's first label. */
function labelInk(paragraph: Paragraph | undefined): string | undefined {
  return paragraph?.lines.flatMap((entry) => entry.segments).find((segment) => segment.label !== null && segment.label !== '_rest')?.ink;
}

function cleanValue(text: string): string {
  return printed(text).replace(/^[\s|;,:\u00b7\u2022]+|[\s|;,\u00b7\u2022]+$/g, '').trim();
}

interface Collector {
  slots: SlotLine[];
  pairs: { label: string; printed: string; value: string; spans: SpanId[]; rare: boolean; beside: boolean; closed?: boolean }[];
  entries: { head: string | null; name: string; desc: string; nameLook: string; spans: SpanId[]; bullet: boolean; stop: '.' | ':' }[];
  free: FreeText[];
  heads: string[];
}

/** A slot line keeps its own tone: a lede set right under the tier line is not the tier line's paragraph. */
function addSlot(out: Collector, first: LineSpan | undefined, text: string, spans: SpanId[], endHyphen: SlotLine['endHyphen'] = null, chips: string[] | null = null): void {
  const look = first ? toneOf(first) : '';
  const nth = out.slots.filter((slot) => slot.look === look).length;
  out.slots.push({ look, nth, place: out.slots.length, text: printed(text), italic: first?.italic ?? false, spans, endHyphen, ...(chips ? { chips } : {}) });
}

function firstVisible(line: BookLine): LineSpan | undefined {
  return line.spans.find((span) => !span.symbol && span.text.trim().length > 1) ?? line.spans.find((span) => !span.symbol);
}

/** Text after a pair whose value closed with its label's run, kept as free text (one piece per stat paragraph). */
function spiller(out: Collector, paragraph: Paragraph): (text: string, spans: readonly SpanId[]) => void {
  let piece: { text: string; bullet: boolean; look: string; italic: boolean; spans: SpanId[] } | null = null;
  return (text, spans) => {
    if (piece) {
      piece.text = printed(`${piece.text} ${text}`);
      piece.spans.push(...spans);
      return;
    }
    piece = { text: printed(text), bullet: false, look: paragraph.look, italic: false, spans: [...spans] };
    out.free.push(piece);
  };
}

function readStat(out: Collector, paragraph: Paragraph, continuing: boolean, rules: ReadingRules): void {
  let last = continuing ? out.pairs[out.pairs.length - 1] : undefined;
  const spill = spiller(out, paragraph);
  // A stat line set in one font is read whole, so a pair wrapped over two lines ("12 STR, 14" /
  // "DEX, 8 WIL", "acid squirt (d8," / "blast)") stays one pair.
  if (paragraph.lines.every((entry) => !entry.segments.some((segment) => segment.label !== null)) && paragraph.lines.some((entry) => entry.beside.length)) {
    const spans = paragraph.lines.flatMap((entry) => entry.line.spans.map((span) => span.id));
    for (const pair of besidePairs(joinLines(paragraph.lines), rules)) out.pairs.push({ label: pair.label, printed: pair.printed, value: pair.value, spans, rare: false, beside: true });
    return;
  }
  for (const entry of paragraph.lines) {
    if (entry.segments.some((segment) => segment.label !== null)) {
      for (const segment of entry.segments) {
        if (segment.label !== null) {
          last = { label: segment.label, printed: segment.printed, value: segment.text, spans: [...segment.spans], rare: segment.rare, beside: false, closed: segment.closed === true };
          out.pairs.push(last);
        } else if (segment.text.trim() && last?.closed) spill(segment.text, segment.spans);
        else if (segment.text.trim() && last) {
          last.value += ` ${segment.text}`;
          last.spans.push(...segment.spans);
        }
      }
    } else if (entry.beside.length) {
      for (const pair of entry.beside) {
        last = { label: pair.label, printed: pair.printed, value: pair.value, spans: entry.line.spans.map((span) => span.id), rare: false, beside: true };
        out.pairs.push(last);
      }
    } else if (last?.closed) spill(entry.text, entry.line.spans.map((span) => span.id));
    else if (last) {
      last.value += ` ${entry.text}`;
      last.spans.push(...entry.line.spans.map((span) => span.id));
    }
  }
}

function readEntry(out: Collector, paragraph: Paragraph, head: string | null, text: string): boolean {
  const lead = stripBullet(paragraph.first.text).trim();
  const bare = stripBullet(text);
  if (paragraph.kind === 'entry' && /[.:]$/.test(lead) && bare.startsWith(lead.slice(0, -1))) {
    out.entries.push({ head, name: lead.replace(/[.:]+$/, '').trim(), desc: bare.slice(lead.length).replace(/^[.:\s]+/, '').trim(), nameLook: entryKey(paragraph.first), spans: spansOf(paragraph), bullet: paragraph.lines[0]?.line.bullet === true, stop: lead.endsWith(':') ? ':' : '.' });
    return true;
  }
  const split = /^(.{1,80}?)[.:]\s*(.*)$/.exec(bare);
  if (!split) return false;
  out.entries.push({ head, name: (split[1] ?? '').trim(), desc: (split[2] ?? '').replace(/^[:\s]+/, '').trim(), nameLook: entryKey(paragraph.first), spans: spansOf(paragraph), bullet: paragraph.kind === 'bullet', stop: bare.charAt((split[1] ?? '').length) === ':' ? ':' : '.' });
  return true;
}

export function readRecord(lines: readonly BookLine[], record: StatRecord, bookRules: ReadingRules, nameRest: string): RecordReading {
  const body = recordColumns(withRaisedSpans(record.lines.flatMap((index) => (lines[index] ? [lines[index]] : []))));
  const rules = withRecordInks(bookRules, body);
  const out: Collector = { slots: [], pairs: [], entries: [], free: [], heads: [] };
  let seenStat = false;
  let head: string | null = null;
  let before: Paragraph | null = null;
  // A grid's lines are read apart and its pairs come where its label line stood, as a stat line.
  const grids = labelGrids(body, (key) => rules.labels.has(key) || rules.scoreLabels.has(key) || rules.beside.has(key));
  const gridLines = new Set(grids.flatMap((grid) => [grid.labelLine, grid.valueLine]));
  const place = new Map(body.map((line, at) => [line.index, at]));
  const paragraphs = buildParagraphs(body.filter((line) => !gridLines.has(line.index)), rules);
  // A write-up stands above the stat box where single labels in another ink come before its first
  // row (an NPC's "Speech:", "Possessions:" in black over the coloured "Level … AC … HP").
  // Its labels are read, but the statblock's slots still follow it (the line of its kind), and
  // its one-off notes ("Wart pus:") are no abilities.
  const boxAt = paragraphs.findIndex((paragraph) => paragraph.box);
  const boxInk = boxAt > 0 ? labelInk(paragraphs[boxAt]) : undefined;
  let writeUp = boxInk !== undefined;
  const unread = [...grids];
  const readGrids = (upTo: number): void => {
    while (unread[0] && (place.get(unread[0].labelLine) ?? 0) < upTo) {
      for (const pair of unread.shift()?.pairs ?? []) out.pairs.push({ ...pair, spans: [...pair.spans], rare: false, beside: false });
      if (!writeUp) seenStat = true;
    }
  };
  for (const [at, paragraph] of paragraphs.entries()) {
    readGrids(place.get(paragraph.lines[0]?.line.index ?? -1) ?? 0);
    if (at >= boxAt || (paragraph.kind === 'stat' && labelInk(paragraph) === boxInk)) writeUp = false;
    const kindBefore = before?.kind ?? null;
    const columnBefore = before?.lines[before.lines.length - 1]?.line.cardColumn;
    before = paragraph;
    if (paragraph.kind === 'head') {
      if (seenStat) {
        head = normKey(paragraph.lines.map((entry) => entry.text).join(' '));
        out.heads.push(head);
      } else addSlot(out, paragraph.first, paragraph.lines.map((entry) => entry.text).join(' '), spansOf(paragraph));
      continue;
    }
    // Stat lines read as stats before any section head, and after one when they hold two labels or
    // more (an NPC's write-up may put its stat box under a head of its own).
    if (paragraph.kind === 'stat' && (head === null || paragraph.lines.some((entry) => entry.segments.filter((segment) => segment.label !== null).length >= 2))) {
      if (!writeUp) seenStat = true;
      readStat(out, paragraph, kindBefore === 'stat', rules);
      continue;
    }
    if (writeUp && paragraph.kind === 'entry') {
      out.free.push({ text: printed(joinLines(paragraph.lines)), bullet: false, look: paragraph.look, italic: paragraph.first.italic, spans: spansOf(paragraph) });
      continue;
    }
    if (!seenStat && (paragraph.kind === 'text' || paragraph.kind === 'bullet')) {
      for (const entry of paragraph.lines) addSlot(out, firstVisible(entry.line), entry.text, entry.line.spans.map((span) => span.id), entry.line.endHyphen, chipsOf(entry.line));
      continue;
    }
    const text = joinLines(paragraph.lines);
    const lastEntry = out.entries[out.entries.length - 1];
    // Text after an entry belongs to it while no new heading came between (a d6 table under
    // "ENCOUNTERS" is no part of the last trait).
    // Without headings, plain text that goes on in the next column after an entry is its end (a card set in two columns).
    const columnGoesOn = paragraph.kind === 'text' && kindBefore === 'entry' && columnBefore === 'left' && paragraph.lines[0]?.line.cardColumn === 'right';
    if (lastEntry && lastEntry.head === head && (paragraph.kind === 'stat' || paragraph.kind === 'text') && seenStat && (head !== null || columnGoesOn)) {
      lastEntry.desc = `${lastEntry.desc}\n\n${text}`.trim();
      lastEntry.spans.push(...spansOf(paragraph));
      continue;
    }
    // Bullets under an entry that is no bullet itself are its list (the outcomes an entry lists).
    const bulleted = paragraph.lines[0]?.line.bullet === true;
    if (lastEntry && !lastEntry.bullet && lastEntry.head === head && head !== null && bulleted && seenStat) {
      lastEntry.desc = `${lastEntry.desc}\n${LIST_ITEM}${stripBullet(text).trim()}`;
      lastEntry.spans.push(...spansOf(paragraph));
      continue;
    }
    if ((paragraph.kind === 'entry' || paragraph.kind === 'stat' || (paragraph.kind === 'bullet' && /^[^.:]{1,40}:\s/.test(stripBullet(text)) && nameLike(stripBullet(text).slice(0, stripBullet(text).indexOf(':'))))) && readEntry(out, paragraph, head, text)) continue;
    out.free.push({ text: printed(text), bullet: paragraph.kind === 'bullet', look: paragraph.look, italic: paragraph.first.italic, spans: spansOf(paragraph) });
  }
  readGrids(Infinity);
  const pairs: LabelPair[] = out.pairs.map((pair, ordinal) => ({ ...pair, value: cleanValue(pair.value), ordinal }));
  const entries: EntryRead[] = out.entries.map((entry) => ({ head: entry.head, name: printed(entry.name), desc: entry.desc.trim(), nameLook: entry.nameLook, spans: entry.spans, stop: entry.stop }));
  // A score's own column in a grid outranks the same label on a later row ("Saving Throws Dex +6").
  const ownCells = gridScoreCells(grids, rules.scoreLabels);
  const cells = scoreCells(body, rules);
  return {
    record: record.id,
    name: record.name,
    nameSpans: [record.nameSpan],
    nameRest,
    slots: out.slots,
    pairs,
    entries,
    free: out.free,
    heads: out.heads,
    cells: [...ownCells, ...cells.cells.filter((cell) => !ownCells.some((own) => own.label === cell.label))],
    columns: cells.columns,
  };
}
