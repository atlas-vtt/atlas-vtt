import type { SpanId } from '../pipeline/analysisTypes';
import type { BookLine } from './detectTypes';
import { leadLabels } from './labelCandidates';
import { continuesParagraph, nameLike, wrapsName } from './nameLines';
import { normKey, printed, titleCase } from './textNorm';

/**
 * A record's name from its name lines (§6.3 "Names"): each line's leading run of spans in the name's
 * look, wrapped lines joined, capitals title-cased, and a trailing parenthetical dropped when that
 * look carries it outside records too ("(Levels 2–4)"). What a line sets apart from its leading run
 * is a slot, not the name: a run in another style, or one past a gap no word space makes ("CREATURE 3"
 * set flush right, a rating tabbed off, the heading of the next column on the same baseline).
 */

/** A gap between two runs of a name line wider than this many ems is a tab or a column, never a word space. */
export const FIELD_GAP_EM = 2;

export interface NameParts {
  readonly name: string;
  readonly span: SpanId;
  /** Text on the name lines in another look: read later as a slot. */
  readonly rest: string;
}

export function nameOf(lines: readonly BookLine[], nameLines: readonly number[], strippable: ReadonlySet<string>): NameParts {
  const first = lines[nameLines[0] ?? 0];
  const look = first?.look ?? '';
  const parts: string[] = [];
  const rest: string[] = [];
  let span: SpanId = first?.spans[0]?.id ?? 'p0:s0';
  let found = false;
  for (const index of nameLines) {
    let leading = true;
    let end: number | null = null;
    for (const lineSpan of lines[index]?.spans ?? []) {
      if (lineSpan.symbol) continue;
      if (end !== null && lineSpan.text.trim() && lineSpan.bbox[0] - end > FIELD_GAP_EM * lineSpan.size) leading = false;
      if (lineSpan.text.trim()) end = lineSpan.bbox[2];
      if (leading && (lineSpan.look === look || !lineSpan.text.trim())) {
        if (!found && lineSpan.text.trim()) {
          span = lineSpan.id;
          found = true;
        }
        parts.push(lineSpan.text);
      } else {
        rest.push(lineSpan.text);
      }
    }
    parts.push(' ');
  }
  let name = printed(parts.join(''));
  const paren = /\s*\(([^()]*)\)$/.exec(name);
  if (paren && strippable.has(parenKey(paren[1] ?? ''))) name = name.slice(0, paren.index).trim();
  return { name: titleCase(name), span, rest: printed(rest.join(' ')) };
}

/** A statblock's head is at most this many lines above its first stat line. */
const HEAD_LINES = 6;
/** Lines whose sizes differ by less than this (pt) are set the same size. */
const SAME_SIZE_PT = 0.25;

function bold(line: BookLine): boolean {
  return line.spans.find((span) => !span.symbol && span.text.trim())?.bold ?? false;
}

/** `a` is set more prominently than `b`: larger, or as large and bold where `b` is not. */
function moreProminent(a: BookLine, b: BookLine): boolean {
  if (Math.abs(a.size - b.size) >= SAME_SIZE_PT) return a.size > b.size;
  return bold(a) && !bold(b);
}

/** Opens with a run-in entry name: a first run that ends in a full stop, text after it ("Multiattack. …"). */
function opensEntry(line: BookLine): boolean {
  const runs = line.spans.filter((span) => !span.symbol && span.text.trim());
  return runs.length > 1 && /\.$/.test(runs[0]?.text.trim() ?? '');
}

/** Opens with a label: words before a colon, or a styled run the Book prints as a label again and again. A run set apart after a name (a rating, a mark) makes the name no label. */
function leadsWithLabel(line: BookLine, recurring: readonly string[]): boolean {
  return /^[^:]{1,40}:\s*\S/.test(line.text.trim()) || leadLabels(line).some((label) => recurring.includes(label));
}

/**
 * The run of name lines `from` starts, where it reads as a name, its stat labels aside (a rating may
 * share its line): led by no label ("Role: …") or entry name, continuing no paragraph, and its last
 * line shaped as a name and a paragraph of its own.
 */
function nameRunAt(lines: readonly BookLine[], own: readonly BookLine[], from: BookLine, labels: readonly (readonly string[])[]): number[] | null {
  if (leadsWithLabel(from, labels[from.index] ?? []) || opensEntry(from) || continuesParagraph(lines, from)) return null;
  const run = runFrom(own, from, labels);
  const last = lines[run[run.length - 1] ?? -1];
  return last && nameLike(lines, last, []) ? run : null;
}

/** `from` and the lines of `own` right under it that wrap it, as indices: a stat line set in the name's look wraps no name. */
function runFrom(own: readonly BookLine[], from: BookLine, labels: readonly (readonly string[])[]): number[] {
  const names = [from];
  for (const line of own.slice(own.indexOf(from) + 1)) {
    const last = names[names.length - 1];
    if (!last || !wrapsName(last, line) || (labels[line.index] ?? []).length > 0) break;
    names.push(line);
  }
  return names.map((line) => line.index);
}

/** The first of `own` and the lines that wrap it. */
export function leadingNameLines(own: readonly BookLine[], labels: readonly (readonly string[])[]): number[] {
  const first = own[0];
  return first ? runFrom(own, first, labels) : [];
}

/**
 * The name lines of a statblock whose lines are `own`, in reading order: of its head (the lines
 * above its first stat line, or its first line where it opens with one), the line that reads as a
 * name set most prominently, the first of equals, with the lines that wrap it. A maker, kind or rank
 * line set small or light above the name is no name, however near the top it stands, nor is a line
 * that leads with a label ("Role: …"), however large. Null where no line of the head reads as a name.
 */
export function headNameLines(lines: readonly BookLine[], own: readonly BookLine[], labels: readonly (readonly string[])[]): number[] | null {
  const stat = own.findIndex((line) => (labels[line.index] ?? []).length > 0);
  let best: { readonly line: BookLine; readonly run: number[] } | null = null;
  for (const line of own.slice(0, Math.min(HEAD_LINES, stat < 1 ? 1 : stat))) {
    const run: number[] | null = best && !moreProminent(line, best.line) ? null : nameRunAt(lines, own, line, labels);
    if (run) best = { line, run };
  }
  return best?.run ?? null;
}

/** A parenthetical with its numbers as `#`: "(Levels 2–4)" and "(Levels 5–7)" are one. */
function parenKey(text: string): string {
  return normKey(text).replace(/\d+/g, '#');
}

/** Parentheticals that end name-look lines outside records too, twice or more: level ranges, not names. */
export function strippableParentheticals(lines: readonly BookLine[], looks: ReadonlySet<string>, inRecordNames: ReadonlySet<number>): Set<string> {
  const outside = new Map<string, number>();
  for (const line of lines) {
    if (!looks.has(line.look) || inRecordNames.has(line.index)) continue;
    const paren = /\(([^()]*)\)$/.exec(line.text);
    if (paren?.[1]) outside.set(parenKey(paren[1]), (outside.get(parenKey(paren[1])) ?? 0) + 1);
  }
  return new Set([...outside].filter(([, count]) => count >= 2).map(([key]) => key));
}

/** `${variant}:${normalised name}:${n}`: the n-th record of that name in the variant. */
export function recordKeys(records: readonly { variant: string; name: string }[]): string[] {
  const seen = new Map<string, number>();
  return records.map((record) => {
    const base = `${record.variant}:${normKey(record.name)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}:${n}`;
  });
}
