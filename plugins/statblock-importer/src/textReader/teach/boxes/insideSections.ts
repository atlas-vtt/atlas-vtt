import type { BookLine, StatRecord } from '../../../detect/detectTypes';
import { headNameLines, leadingNameLines } from '../../../detect/recordNames';
import { unionAll } from '../../../geometry/rect';
import type { BoxBook, BoxedStatblock } from './boxTypes';
import { inside, linesInside } from './boxedRecords';
import { faceOf } from './lookAlikes';

/**
 * Headings a Book prints inside its statblocks (the title over each one's list of abilities) start
 * records of their own where detection takes them for names: a statblock then ends where its first
 * such heading starts, and the heading's record runs on into whatever follows. The statblocks the
 * user boxed tell them apart: a record that starts inside a box, below the box's name, starts at
 * such a heading, and so does every record starting in that look, unless a box sets its name in it.
 * A section is no statblock of its own: it goes on with the statblock record that runs right into
 * it, as far as its lines are set in faces the boxes hold (the prose after a statblock is set in
 * another) and no other record claims them. Pure.
 */

/** A section goes on with the record above across at most this many lines no record holds. */
const MAX_FREE_BETWEEN = 2;

export interface Sections {
  /** The looks of the record starts the confirmed boxes hold below their names, but for the looks their names are set in. */
  readonly looks: ReadonlySet<string>;
  /** The faces of every line the confirmed boxes hold. */
  readonly faces: ReadonlySet<string>;
}

export function sectionsOf(book: BoxBook, records: readonly StatRecord[], confirmed: readonly BoxedStatblock[]): Sections {
  const { lines, labels } = book;
  const starts = records.flatMap((record) => lines[record.nameLines[0] ?? -1] ?? []);
  const looks = new Set<string>();
  const nameLooks = new Set<string>();
  const faces = new Set<string>();
  for (const statblock of confirmed) {
    const own = linesInside(lines, statblock);
    for (const line of own) faces.add(faceOf(line.look));
    const head = new Set(headNameLines(lines, own, labels) ?? leadingNameLines(own, labels));
    for (const index of head) nameLooks.add(lines[index]?.look ?? '');
    const below = Math.max(-1, ...head);
    for (const start of starts) if (start.index > below && statblock.parts.some((part) => inside(start, part))) looks.add(start.look);
  }
  for (const look of nameLooks) looks.delete(look);
  return { looks, faces };
}

export function startsSection(lines: readonly BookLine[], record: StatRecord, sections: Sections): boolean {
  return sections.looks.has(lines[record.nameLines[0] ?? -1]?.look ?? '');
}

function lastLine(record: StatRecord): number {
  return Math.max(...record.nameLines, ...record.lines);
}

function withBody(lines: readonly BookLine[], record: StatRecord, body: readonly number[]): StatRecord {
  const first = lines[record.nameLines[0] ?? -1];
  const all = [...record.nameLines, ...body];
  const frame = unionAll(all.flatMap((index) => (lines[index] && lines[index]?.page === first?.page ? [lines[index].bbox] : [])));
  const pages = [...new Set(all.flatMap((index) => lines[index]?.page ?? []))].sort((a, b) => a - b);
  return { ...record, lines: [...body], pages, ...(frame ? { frame } : {}) };
}

/**
 * Each record of `records` that is no section, with the sections of `all` (in book order) that
 * start right after it, one after another: each section's lines up to the first one `claimed` or
 * set in a face no box holds.
 */
export function withSections(lines: readonly BookLine[], records: readonly StatRecord[], all: readonly StatRecord[], sections: Sections, claimed: (index: number) => boolean): StatRecord[] {
  if (sections.looks.size === 0) return [...records];
  const held = new Set(all.flatMap((record) => [...record.nameLines, ...record.lines]));
  const ordered = [...all].sort((a, b) => (a.nameLines[0] ?? 0) - (b.nameLines[0] ?? 0));
  return records.map((record) => {
    if (startsSection(lines, record, sections)) return record;
    const body = [...record.lines];
    let last = lastLine(record);
    for (;;) {
      const section = ordered.find((other) => (other.nameLines[0] ?? -1) > last);
      const start = section?.nameLines[0];
      if (!section || start === undefined || !startsSection(lines, section, sections)) break;
      const between = Array.from({ length: start - last - 1 }, (_, at) => last + 1 + at);
      const page = lines[last]?.page ?? 0;
      if (between.length > MAX_FREE_BETWEEN || between.some((index) => held.has(index)) || (lines[start]?.page ?? page) > page + 1) break;
      const own = [...between, ...section.nameLines, ...section.lines].sort((a, b) => a - b);
      const cut = own.findIndex((index) => claimed(index) || !sections.faces.has(faceOf(lines[index]?.look ?? '')));
      const taken = cut < 0 ? own : own.slice(0, cut);
      if (!taken.includes(start)) break;
      body.push(...taken);
      last = Math.max(...taken);
      if (cut >= 0) break;
    }
    return body.length === record.lines.length ? record : withBody(lines, record, body);
  });
}
