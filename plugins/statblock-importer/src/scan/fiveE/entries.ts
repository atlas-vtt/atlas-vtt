import type { FiveEFields, Rect, ScanFlag } from '../scanTypes';
import { headingOf, leadingHeading, LEGENDARY_INTRO, type BodyItem, type Section } from './headings';
import { joinLines, type ReadLine } from './lines';
import type { PartialReading } from './partialReading';
import { tidy } from './tidy';

/**
 * A line that begins an entry: a name of at most eight words in capitals (small words such as "of"
 * aside), an optional note in brackets ("(Recharge 5-6)"), a full stop, and then more text.
 */
export const ENTRY = /^((?:[A-Z0-9][\w'\u2019-]*|of|the|and|in|to|with|a|an|or|for|from|on|at|by)(?: (?:[A-Z0-9(][\w'\u2019/\u2013-]*\)?|of|the|and|in|to|with|a|an|or|for|from|on|at|by)){0,7}?(?: ?\([^)]{1,60}\))?)\. ?(?=\S)(.*)$/;

/** An entry's name alone on its line, the text below it: a long name with its note fills the line ("… (Humanoid or Hybrid Form Only)."). */
const NAME_ALONE = /^((?:[A-Z0-9][\w'\u2019-]*)(?: (?:[A-Z0-9(][\w'\u2019/\u2013-]*\)?|of|the|and|in|to|with|a|an|or|for|from|on|at|by)){1,7}?(?: ?\([^)]{1,60}\))?)\.$/;

/** An entry stands this many line pitches below the text above it, at least. */
const ENTRY_GAP = 1.18;
/** Two lines begin alike when their left edges lie no further apart than this share of the column's width. */
const FLUSH = 0.012;
/** A line of at most this many characters that begins further than this share of the column's width from its margin is no heading. */
const OFF_MARGIN_SPECK = 2;
const OFF_MARGIN = 0.05;
/** Below this confidence the recogniser had no trust in a word. */
const NO_TRUST = 45;

/** The lines of a spell list ("At Will: …", "2/Day Each: …") each begin a line, as they are printed. */
export function withListLines(text: string): string {
  return text.replace(/ (?=(?:At Will|\d+\/Day(?: Each)?):)/g, '\n');
}

interface OpenEntry {
  readonly name: string;
  readonly lines: string[];
  /** Its text has announced a list, so lines that look like entries are items of that list. */
  listed: boolean;
}

/** The name and the first text of an entry, if the line begins one. */
export function entryStart(text: string): { name: string; rest: string } | null {
  const match = ENTRY.exec(text);
  const name = match?.[1] ?? '';
  return match && /[A-Z][a-z]/.test(name) && !/^\d/.test(name) ? { name, rest: match[2] ?? '' } : null;
}

/** An entry's name alone on its line; the entry's text begins on the line below. */
function nameAlone(text: string): { name: string; rest: string } | null {
  const name = NAME_ALONE.exec(text)?.[1];
  return name ? { name, rest: '' } : null;
}

function isUntrusted(line: ReadLine): boolean {
  return line.words.every((word) => word.confidence < NO_TRUST);
}

/** A line that is no text: a few characters, or words the recogniser had no trust in. */
function isJunk(line: ReadLine): boolean {
  return line.text.length <= 3 || isUntrusted(line);
}

/** A few characters neither reading stands behind: the recogniser had no trust in them and the layer has nothing there. */
function isSpeck(line: ReadLine): boolean {
  return line.text.length <= 3 && isUntrusted(line) && line.layerText === '';
}

/** Where the lines of each part mostly begin, counted from the part's left edge. */
function marginsOf(lines: readonly ReadLine[]): Map<number, number> {
  const starts = new Map<number, number[]>();
  for (const line of lines) starts.set(line.part, [...(starts.get(line.part) ?? []), line.x0]);
  return new Map([...starts].map(([part, list]) => [part, list.sort((a, b) => a - b)[list.length >> 1] ?? 0]));
}

/** A strip of a line's column from one height to another, on whole pixels. */
function acrossColumn(line: ReadLine, y0: number, y1: number): Rect {
  return { x0: Math.floor(line.left), y0: Math.floor(y0), x1: Math.ceil(line.left + line.width), y1: Math.ceil(y1) };
}

/**
 * The body's lines with its headings told apart: those that read as one, and those told by their
 * place alone (a line set apart above an entry that is no entry itself, readable or not; an entry
 * set far apart from the text above it has lost its heading altogether).
 */
export function bodyItems(lines: readonly ReadLine[], pitch: number): BodyItem[] {
  const items: BodyItem[] = [];
  const margins = marginsOf(lines);
  lines.forEach((line, index) => {
    const next = lines[index + 1];
    const known = headingOf(line.text) ?? headingOf(line.layerText);
    if (known) {
      items.push({ kind: 'heading', section: known });
      return;
    }
    const entry = entryStart(line.text) !== null;
    const apart = line.gap >= pitch * 1.5 && !entry && !/^(At Will|\d\/Day|Legendary Action Uses)/i.test(line.text)
      && next !== undefined && (entryStart(next.text) !== null || LEGENDARY_INTRO.test(next.text));
    // a heading begins where the column's lines begin: a character or two elsewhere above an entry is a speck of the border or the art
    if (apart && line.text.length <= OFF_MARGIN_SPECK && Math.abs(line.x0 - (margins.get(line.part) ?? line.x0)) > line.width * OFF_MARGIN) return;
    if (apart) {
      const section = leadingHeading(line.text);
      items.push({ kind: 'heading', section, ...(section ? {} : { place: acrossColumn(line, line.y0, line.y1) }) });
      return;
    }
    const last = items[items.length - 1];
    const above = lines[index - 1];
    const lostHeading = entry && Number.isFinite(line.gap) && line.gap >= pitch * 2.2 && above !== undefined;
    if (lostHeading && !(last?.kind === 'heading' && last.section)) items.push({ kind: 'heading', section: null, place: acrossColumn(line, above.y1, line.y0) });
    items.push({ kind: 'line', line });
  });
  return items;
}

function announcesList(text: string): boolean {
  return /[a-z]\)?:$/.test(text) && !/spell|Hit:$|Failure:$|Success:$|Trigger:$|Response:$/i.test(text);
}

/**
 * Whether the text of the line at `index` runs on below it flush with it. The items of a list hang:
 * their first line stands out to the left of the lines under it. An entry's lines all begin alike.
 */
function runsOnFlush(items: readonly BodyItem[], index: number, pitch: number): boolean {
  const item = items[index];
  const below = items[index + 1];
  if (item?.kind !== 'line' || below?.kind !== 'line' || below.line.part !== item.line.part || below.line.gap > pitch * ENTRY_GAP) return false;
  return Math.abs(below.line.x0 - item.line.x0) <= item.line.width * FLUSH;
}

/** The entries of every section, and the text that introduces the legendary actions. */
export function readEntries(items: readonly BodyItem[], pitch: number): PartialReading {
  const fields: FiveEFields = {};
  const flags: ScanFlag[] = [];
  const open: { section: Section; entry: OpenEntry | null; intro: string[] | null } = { section: 'traits', entry: null, intro: null };
  const close = (): void => {
    if (open.entry) (fields[open.section] ??= []).push({ name: open.entry.name, desc: withListLines(tidy(joinLines(open.entry.lines))) });
    if (open.intro) fields.legendary_description = tidy(joinLines(open.intro));
    open.entry = null;
    open.intro = null;
  };
  for (const [index, item] of items.entries()) {
    if (item.kind === 'heading') {
      close();
      if (item.section) open.section = item.section;
      continue;
    }
    const { line } = item;
    if (LEGENDARY_INTRO.test(line.text) && !open.entry) {
      open.intro = [line.text];
      continue;
    }
    const apart = line.gap > pitch * ENTRY_GAP;
    const start = apart || (!open.entry && !open.intro) ? entryStart(line.text) ?? (apart ? nameAlone(line.text) : null) : null;
    if (start && open.entry && !open.entry.listed && announcesList(open.entry.lines.at(-1) ?? '')) open.entry.listed = true;
    // a list ends where an entry begins whose lines do not hang
    if (start && (!open.entry?.listed || runsOnFlush(items, index, pitch))) {
      close();
      open.entry = { name: start.name, lines: start.rest ? [start.rest] : [], listed: false };
    } else if (isSpeck(line)) continue;
    else if (open.intro) open.intro.push(line.text);
    else if (open.entry) open.entry.lines.push(line.text);
    else if (!isJunk(line)) flags.push(`stray:${line.text.slice(0, 30)}`);
  }
  close();
  return { fields, flags };
}
