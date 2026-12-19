import { compactValue, propertyCells } from './propertyCells';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { inkOf, stripBullet } from '../../detect/labelCandidates';
import { endsSentence, nameLike, normKey, wordCount } from '../../detect/textNorm';
import { isCaps } from '../../normalise/styleTable';
import { PARAGRAPH_GAP_EM } from '../../rules/thresholds';
import type { ReadingRules } from './readingTypes';
import { scoreHeader, scoreRow } from './scoreCells';
import { besidePairs, segmentLine, type BesidePair, type LabelInk, type Segment } from './segments';

/**
 * Paragraphs of a record before alignment (spikes-reading §3 rule 1). A paragraph starts at a
 * bullet, an entry lead-in, a label line outside an entry, a heading, or a gap in the same column;
 * a page or column move continues it when the line before did not end a sentence. Stat lines
 * continue while the line before ends in a comma or a digit, or the next starts in lower case.
 */

export type ParagraphKind = 'head' | 'entry' | 'stat' | 'bullet' | 'text';

export interface ParagraphLine {
  readonly line: BookLine;
  readonly text: string;
  readonly segments: readonly Segment[];
  readonly beside: readonly BesidePair[];
}

export interface Paragraph {
  kind: ParagraphKind;
  readonly lines: ParagraphLine[];
  /** The first visible span: an entry's name, a head's text. */
  readonly first: LineSpan;
  /** The tone (`toneOf`) of the first span. */
  readonly look: string;
  /** Holds a styled label (not only words beside numbers). */
  styled: boolean;
  /** The record's first row of two labels or more: where its stat box begins. */
  box?: boolean;
}

/** A head is larger than the body by this many points, or in capitals no smaller than it. */
const HEAD_SIZE_PT = 0.4;
const HEAD_MAX_WORDS = 4;
/** A lead-in alone on its line is a name of at most this many words ("Lightning Breath."). */
const LONE_LEAD_WORDS = 4;
/** Lines of a stat paragraph differing in size by more than this start a new paragraph. */
const STAT_SIZE_PT = 0.6;

/** The ink of an entry name: its size is left out, since card books shrink a long card's text. */
export function entryKey(span: LineSpan): string {
  return inkOf(span);
}

/**
 * The tone of a span: its family (without the advance fingerprint, which subsets of one font may
 * lack), colour and weight, without size. Slot lines and ledes are told apart by tone, since a
 * book that fits text to a card sets one lede in 8 pt and the next in 9.
 */
export function toneOf(span: LineSpan): string {
  return `${span.face.split('~')[0] ?? ''}|${span.color}|${span.bold ? 'b' : ''}${span.italic ? 'i' : ''}`;
}

function firstSpan(line: BookLine): LineSpan | undefined {
  return line.spans.find((span) => !span.symbol && span.text.trim().length > 1) ?? line.spans.find((span) => !span.symbol);
}

function bodySize(lines: readonly BookLine[]): number {
  const counts = new Map<number, number>();
  for (const line of lines) counts.set(Math.round(line.size * 2) / 2, (counts.get(Math.round(line.size * 2) / 2) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 9;
}

/**
 * An entry's name in the book's entry look, or, before a colon, in its italic (the name of an
 * item: "The Frost Blade:"; "See Boons." opening a line is a reference).
 */
function inEntryLook(span: LineSpan, look: string, text: string): boolean {
  const key = entryKey(span);
  return key === look || (text.endsWith(':') && span.italic && !/italic/i.test(look) && key.replace(/-?Italic(?=#)/i, '') === look);
}

/**
 * The line opens with a styled lead-in ending in "." or ":" (an entry's name). A lead-in alone on
 * its line names an entry when the next line goes on in another ink ("Stoneskin." over
 * "Immune to cold.").
 */
export function styledLead(line: BookLine, rules: ReadingRules, next?: BookLine): LineSpan | null {
  const first = firstSpan(line);
  if (!first) return null;
  const following = next && next.page === line.page && !next.bullet && !line.bullet ? firstSpan(next) : undefined;
  const alone = line.spans.every((span) => span === first || span.symbol || !span.text.trim()) && following !== undefined
    && !following.bold && !following.italic && inkOf(following) !== inkOf(first) && wordCount(first.text) <= LONE_LEAD_WORDS;
  let rest = alone && following ? [following] : line.spans.filter((span) => span !== first && !span.symbol && span.text.trim());
  // The full stop may be set in a span of its own ("Magic Resistance" + ". "), after a note in brackets set upright
  // ("Fire Breath" + " (Recharge 5-6). ").
  const stop = /[.:]$/.test(first.text.trim()) ? '' : /^\s*(?:\([^()]{1,24}\))?([.:])/.exec(rest[0]?.text ?? '')?.[1] ?? '';
  let text = `${stripBullet(first.text).trim()}${stop}`;
  // A name may run over several styled spans up to its colon ("Arcane Dagger" + " (" + "p412" + "):").
  if (!alone && !/[.:]$/.test(text)) {
    const plain = rest.findIndex((span) => !span.bold && !span.italic);
    const run = plain > 0 ? rest.slice(0, plain) : [];
    const whole = [first, ...run].map((span) => span.text).join('').trim();
    if (run.length && /:$/.test(whole)) {
      text = stripBullet(whole).trim();
      rest = rest.slice(plain);
    }
  }
  const styled = first.bold || first.italic || rest.some((span) => inkOf(span) !== inkOf(first));
  // An entry name opens with a capital and has text after it: an italic word ending a sentence ("detachment.") is none.
  const after = rest.map((span) => span.text).join('').replace(/^\s*[.:]/, '');
  if (!styled || !/[.:]$/.test(text) || !nameLike(text.slice(0, -1)) || !rest.length || !/^["'\u201c\u2018([]?\p{Lu}/u.test(text) || (text.endsWith('.') && !/\p{L}/u.test(after))) return null;
  if (rules.entryLook !== null && !inEntryLook(first, rules.entryLook, text)) return null;
  return first;
}

/**
 * A line set whole in one bold or italic tone, in a colour the line before has nowhere, is a part
 * of its own ("Large Beast—Sentient—Neutral" under an NPC's write-up), never
 * the end of the value or entry above it. A wrapped value's bold words share the text's colour.
 */
function tonedApart(line: BookLine, previous: BookLine): boolean {
  const spans = line.spans.filter((span) => !span.symbol && span.text.trim());
  const first = spans[0];
  if (!first || !(first.bold || first.italic) || line.bullet || wordCount(line.text) < 2) return false;
  return spans.every((span) => toneOf(span) === toneOf(first)) && previous.spans.every((span) => span.symbol || !span.text.trim() || span.color !== first.color);
}

function colonLead(line: BookLine, rules: ReadingRules): LineSpan | null {
  const lead = styledLead(line, { ...rules, entryLook: null });
  return lead && /:\s*$/.test(lead.text) ? lead : null;
}

function styledLabelIn(segments: readonly { readonly label: string | null }[]): boolean {
  return segments.some((segment) => segment.label !== null);
}

/** A value whose bracket is still open goes on in the next line ("(unimpeded by magical" / "Darkness)"). */
function openBracket(text: string): boolean {
  return (text.match(/\(/g) ?? []).length > (text.match(/\)/g) ?? []).length;
}

function isHead(line: BookLine, text: string, hasLabel: boolean, body: number): boolean {
  // A heading opens with a capital: "or gaze (obeisance)" is the end of a wrapped stat value.
  if (wordCount(text) > HEAD_MAX_WORDS || /[.,:]$/.test(text) || hasLabel || /\d/.test(text) || !/^\p{Lu}/u.test(text)) return false;
  return line.size > body + HEAD_SIZE_PT || (isCaps(text) && line.size >= body - HEAD_SIZE_PT);
}

/**
 * A line in capitals right above an entry's name heads a list, at any size and even right under
 * the stat lines: books set such heads in small capitals, a point under the text.
 */
function headsEntries(text: string, hasLabel: boolean, next: BookLine | undefined, after: BookLine | undefined, rules: ReadingRules): boolean {
  if (!next || wordCount(text) > HEAD_MAX_WORDS || /[.,:]$/.test(text) || hasLabel || /\d/.test(text) || !/^\p{Lu}/u.test(text) || !isCaps(text)) return false;
  return styledLead(next, rules, after) !== null;
}

export function buildParagraphs(lines: readonly BookLine[], rules: ReadingRules): Paragraph[] {
  const body = bodySize(lines);
  const paragraphs: Paragraph[] = [];
  const statInk: LabelInk = { value: null };
  let previous: BookLine | null = null;
  for (const [at, line] of lines.entries()) {
    const text = stripBullet(line.text);
    const first = firstSpan(line);
    // Score table rows ("MOD SAVE", "Str 21 +5 +5") are read by `scoreCells`, never as text.
    if (!text || !first || scoreHeader(text, rules) || scoreRow(text, rules)) continue;
    const inkBefore = statInk.value;
    let segments = segmentLine(line, rules, statInk);
    // The row that sets the stat ink opens the stat box, whatever stands above it (an NPC's write-up).
    const box = inkBefore === null && statInk.value !== null;
    let beside = rules.beside.size || rules.scoreLabels.size ? besidePairs(text, rules).filter((pair) => pair.label !== '_rest' || rules.side === 'before') : [];
    // A one-off label opening a line ("Gaze:", "Climber - Passive:") names an entry, not a value.
    // So does any label opening a bullet ("• Gaze: A target facing…"): a bullet is never a stat line.
    const opensWithRare = segments[0]?.label !== null && (segments[0]?.rare === true || line.bullet);
    if (opensWithRare) segments = [{ label: null, printed: '', text: line.text, spans: line.spans.map((span) => span.id), rare: false }];
    const styledLabel = segments.some((segment) => segment.label !== null);
    const hasLabel = styledLabel || beside.some((pair) => pair.label !== '_rest');
    // Under stat lines any styled "Name:" in whatever ink names an entry and ends the value above
    // ("Encounters: 1d3" / "Gear: Chainmail").
    // Only in the stat block itself: inside the entries a "Failure:" line belongs to its entry (SRD).
    const afterStat = paragraphs[paragraphs.length - 1]?.kind === 'stat' && !paragraphs.some((paragraph) => paragraph.kind === 'entry' || paragraph.kind === 'head');
    // A styled phrase wrapped over the line end goes on here ("… must Save Versus" / "Spell. If the save fails"): no name.
    const before = previous?.spans.filter((span) => !span.symbol && span.text.trim()).pop();
    const wrapped = before !== undefined && previous !== null && !line.bullet && inkOf(before) === inkOf(first) && (before.bold || before.italic) && previous.spans.some((span) => inkOf(span) !== inkOf(before)) && !endsSentence(previous.text);
    const lead = wrapped ? null : styledLead(line, rules, lines[at + 1]) ?? (afterStat && !styledLabelIn(segments) ? colonLead(line, rules) : null);
    const namedLine = lead !== null;
    const leadIsLabel = lead !== null && segments[0]?.label === normKey(lead.text.replace(/[.:]\s*$/, ''));
    const lastStat = paragraphs[paragraphs.length - 1]?.kind === 'stat' && previous !== null && Math.abs(line.size - previous.size) <= STAT_SIZE_PT;
    const head = (!lastStat && isHead(line, text, hasLabel, body)) || headsEntries(text, hasLabel, lines[at + 1], lines[at + 2], rules);
    const last = paragraphs[paragraphs.length - 1];
    const lastText = last?.lines[last.lines.length - 1]?.text ?? '';
    const moved = previous !== null && (line.page !== previous.page || line.column !== previous.column);
    const midSentence = last !== undefined && (!endsSentence(lastText) || /^\p{Ll}/u.test(text));
    const gap = previous !== null && ((line.bbox[1] - previous.bbox[3] > PARAGRAPH_GAP_EM * line.size && !moved) || (moved && !midSentence));
    const inBody = paragraphs.some((paragraph) => paragraph.kind === 'entry' || paragraph.kind === 'head') && last?.kind === 'entry';
    let start = !last || line.bullet || (lead !== null && !leadIsLabel) || (hasLabel && !inBody) || head || gap || last.kind === 'head' || box || (previous !== null && tonedApart(line, previous));
    // A styled stat line's value runs on in the next line; a one-font stat line ends at its line end
    // unless it ends in a comma (Cairn: the description follows right under it).
    if (last?.kind === 'stat' && last.styled && previous && !hasLabel && !line.bullet && !namedLine && !head && !gap && !tonedApart(line, previous) && Math.abs(line.size - previous.size) <= STAT_SIZE_PT) start = false;
    if (last?.kind === 'stat' && !last.styled && !hasLabel) start = true;
    if (last?.kind === 'stat' && previous && !styledLabel && !namedLine && !gap && !head && !line.bullet && Math.abs(line.size - previous.size) <= STAT_SIZE_PT
      && (/[,;\d]$/.test(lastText.trim()) || /^\p{Ll}/u.test(text) || (text.startsWith('(') && /\p{L}$/u.test(lastText.trim())) || openBracket(lastText))) {
      start = false;
      segments = [{ label: null, printed: '', text: line.text, spans: line.spans.map((span) => span.id), rare: false }];
      beside = [];
    }
    // A complete compact metric row does not absorb the ordinary prose directly below it.
    const priorSegments = last?.lines[last.lines.length - 1]?.segments;
    if (last?.kind === 'stat' && last.styled && !hasLabel && !namedLine && !head && !line.bullet
      && (priorSegments?.every(segment => segment.label !== null && (segment.label === '_rest' || compactValue(segment.text)))
        || ((propertyCells(last.lines[0]!.line, rules)?.length ?? 0) >= 2 && /\bd\d+(?:[+−-]\d+)?$/.test(lastText.trim())))
      && /^\p{Lu}/u.test(text) && wordCount(text) > HEAD_MAX_WORDS && !first.bold && !first.italic) start = true;
    const entry: ParagraphLine = { line, text: line.text, segments, beside };
    if (!start && last) {
      last.lines.push(entry);
      if (styledLabel) last.styled = true;
    } else {
      const seenStat = paragraphs.some((paragraph) => paragraph.kind === 'stat');
      const afterHead = paragraphs.some((paragraph) => paragraph.kind === 'head') && seenStat;
      let kind: ParagraphKind;
      if (head) kind = 'head';
      else if (lead && !leadIsLabel && (afterHead || inBody || !hasLabel || (seenStat && /^[^.:]{1,60}[.:]\s/.test(text)))) kind = 'entry';
      else if (hasLabel) kind = 'stat';
      else if (line.bullet && /^[^.:]{1,40}:/.test(text) && nameLike(text.slice(0, text.indexOf(':')))) kind = 'entry';
      else kind = line.bullet ? 'bullet' : 'text';
      paragraphs.push({ kind, lines: [entry], first, look: toneOf(first), styled: styledLabel, ...(box && { box }) });
      if (kind === 'entry' || kind === 'head') statInk.entries = true;
    }
    previous = line;
  }
  return paragraphs;
}

/** Joins a paragraph's lines: a line-end hyphen the book closes up goes, one it keeps stays, else a space. */
export function joinLines(lines: readonly ParagraphLine[]): string {
  let out = '';
  lines.forEach((entry, index) => {
    const text = (index === 0 ? stripBullet(entry.text) : entry.text).trim();
    if (!out) {
      out = text;
      return;
    }
    const before = lines[index - 1]?.line.endHyphen ?? null;
    if (before === 'join') out = out.replace(/-$/, '') + text;
    else if (before !== null && /-$/.test(out)) out += text;
    else out += ` ${text}`;
  });
  return out.replace(/\s+/g, ' ').trim();
}
