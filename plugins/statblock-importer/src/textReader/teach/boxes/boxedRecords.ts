import type { BookLine, Detection, StatRecord, Variant } from '../../../detect/detectTypes';
import { headNameLines, leadingNameLines, nameOf } from '../../../detect/recordNames';
import { HAS_WORD, normKey, printed, titleCase } from '../../../detect/textNorm';
import { withoutSize } from '../../../detect/variants';
import { unionAll } from '../../../geometry/rect';
import type { BoxedStatblock, BoxPart } from './boxTypes';
import { pageLines } from './pageLines';
import { labelVocabulary, leadingRun, tailLabels } from './nameTail';

/**
 * Records teaching makes where detection made none, shaped as detection shapes its own so the rules
 * read them as any record. A statblock the user boxed where detection saw no record is the Book's
 * lines inside its parts, part by part in reading order, named by the line its head sets most
 * prominently (`headNameLines`), else by its first line. A box that starts at the name of a record
 * it does not cover (one detection ran on past its statblock) takes that record's place and kind.
 * Any other takes the kind detection gave the records whose names are set in the same face and
 * colour; with none, the boxes set so are a kind of their own, as detection groups records by the
 * look of their names (`withoutSize`). A name line whose recurring labels stand in a slot tail after
 * the name ("(Medium undead) (450 XP)") names the record by its leading run (`tailLabels`). Pure.
 */

export function inside(line: BookLine, part: BoxPart): boolean {
  const [x0, y0, x1, y1] = line.bbox;
  const x = (x0 + x1) / 2;
  const y = (y0 + y1) / 2;
  return line.page === part.page && x >= part.rect[0] && x <= part.rect[2] && y >= part.rect[1] && y <= part.rect[3];
}

/** The lines inside the statblock's parts, each once, in the parts' order and within a part as the Book reads. */
export function linesInside(lines: readonly BookLine[], { parts }: BoxedStatblock): BookLine[] {
  const taken = new Set<number>();
  return parts.flatMap((part) => pageLines(lines, part.page).filter((line) => {
    if (taken.has(line.index) || !line.text.trim() || !inside(line, part)) return false;
    taken.add(line.index);
    return true;
  }));
}

/** Lines stand in one row where the lower starts above this share of the upper one's height. */
const ONE_ROW = 0.5;

/** `own` with the lines of the statblock's first part from top to bottom, as the eye reads a head: a table under a title may come before it in the Book's order. */
function headFirst(own: readonly BookLine[], { parts: [first] }: BoxedStatblock): BookLine[] {
  const head = first ? own.filter((line) => inside(line, first)) : [];
  const rows: BookLine[][] = [];
  for (const line of [...head].sort((a, b) => a.bbox[1] - b.bbox[1])) {
    const row = rows[rows.length - 1]?.[0];
    if (row && line.bbox[1] < row.bbox[1] + ONE_ROW * (row.bbox[3] - row.bbox[1])) rows[rows.length - 1]?.push(line);
    else rows.push([line]);
  }
  return [...rows.flatMap((row) => row.sort((a, b) => a.bbox[0] - b.bbox[0])), ...own.filter((line) => !head.includes(line))];
}

/** The lines that name a statblock whose lines are `own`: the most prominent of its head, else its first line with a word. */
export function namesOf(lines: readonly BookLine[], own: readonly BookLine[], labels: readonly (readonly string[])[], statblock: BoxedStatblock): number[] {
  const eye = headFirst(own, statblock);
  const worded = eye.findIndex((line) => HAS_WORD.test(line.text));
  return headNameLines(lines, eye, labels) ?? leadingNameLines(eye.slice(Math.max(0, worded)), labels);
}

/** The name of a record named by one line whose labels (the Book's, on that line) stand in a slot tail: the line's leading run. Null for any other. */
function slotCutName(lines: readonly BookLine[], labels: readonly (readonly string[])[], nameLines: readonly number[]): string | null {
  const first = lines[nameLines[0] ?? -1];
  if (!first || nameLines.length !== 1 || !tailLabels(first, labels[first.index] ?? [], labelVocabulary(labels))) return null;
  return titleCase(printed(leadingRun(first)));
}

/** Marks a book sets round a name or after it, before its stats. */
const TRIMMINGS = /^[\s·•▪–—-]+|[\s·•▪:;,–—-]+$/gu;

/** A record of `nameLines` and `body` (indices into `lines`), framed on the page its name is set on. */
export function recordOf(lines: readonly BookLine[], labels: readonly (readonly string[])[], nameLines: readonly number[], body: readonly number[], variant: string, detection: StatRecord['detection']): StatRecord | null {
  const first = lines[nameLines[0] ?? -1];
  if (!first) return null;
  const read = nameOf(lines, nameLines, new Set());
  const name = (slotCutName(lines, labels, nameLines) ?? read.name).replace(TRIMMINGS, '');
  const { span } = read;
  const all = [...nameLines, ...body];
  const bboxOf = (index: number): BookLine['bbox'] => lines[index]?.bbox ?? first.bbox;
  const frame = unionAll(all.filter((index) => lines[index]?.page === first.page).map(bboxOf));
  return {
    id: span,
    key: `${variant}:${normKey(name)}:${first.index}`,
    name,
    nameSpan: span,
    pages: [...new Set(all.map((index) => lines[index]?.page ?? first.page))].sort((a, b) => a - b),
    anchor: { page: first.page, bbox: unionAll(nameLines.map(bboxOf)) ?? first.bbox },
    ...(frame ? { frame } : {}),
    variant,
    shape: 'block',
    nameLines: [...nameLines],
    lines: [...body],
    detection,
  };
}

/** The record of each statblock, in their order; `null` where its parts hold no text or an earlier box starts at the same name. */
export function boxedRecords(lines: readonly BookLine[], labels: readonly (readonly string[])[], detection: Detection, statblocks: readonly BoxedStatblock[]): (StatRecord | null)[] {
  const byLook = new Map(detection.variants.filter((variant) => variant.statblock && variant.shape === 'block').map((variant) => [withoutSize(variant.start), variant.id]));
  const byId = new Map(detection.records.map((record) => [record.id, record.variant]));
  const added = new Map<string, string>();
  const taken = new Set<string>();
  return statblocks.map((statblock) => {
    const own = linesInside(lines, statblock);
    const nameLines = namesOf(lines, own, labels, statblock);
    const first = lines[nameLines[0] ?? -1];
    if (!first) return null;
    const { span } = nameOf(lines, nameLines, new Set());
    if (taken.has(span)) return null;
    taken.add(span);
    const look = withoutSize(first.look);
    const known = byId.get(span) ?? byLook.get(look) ?? added.get(look);
    const variant = known ?? `boxed${added.size + 1}`;
    if (!known) added.set(look, variant);
    const body = own.flatMap((line) => (nameLines.includes(line.index) ? [] : [line.index]));
    return recordOf(lines, labels, nameLines, body, variant, { score: 1, reasons: ['The user boxed it.'] });
  });
}

/**
 * A detected record the user's box holds as the box frames it, where detection named it by another
 * line than the box's name (it started the record at a section heading inside the statblock, or ran
 * on from one above): the box's lines under the box's name, keeping the record's id and kind so it
 * is read in the record's place; where detection named it by the box's name, the record as detected
 * with a slot tail cut from its name (`slotCutName`). Null where nothing changes, or the box's head
 * holds no line that reads as a name.
 */
export function boxFramed(lines: readonly BookLine[], labels: readonly (readonly string[])[], record: StatRecord, statblock: BoxedStatblock): StatRecord | null {
  const own = linesInside(lines, statblock);
  const nameLines = headNameLines(lines, headFirst(own, statblock), labels);
  if (!nameLines) return null;
  if (nameLines[0] === record.nameLines[0]) {
    const name = slotCutName(lines, labels, record.nameLines);
    return name === null ? null : { ...record, name };
  }
  const body = own.flatMap((line) => (nameLines.includes(line.index) ? [] : [line.index]));
  const made = recordOf(lines, labels, nameLines, body, record.variant, record.detection);
  return made && { ...made, id: record.id, key: record.key };
}

/** A record up to the first line `taken` holds: what runs on into a statblock the user boxed ends where that starts. As it is where it holds none. */
export function shortOf(lines: readonly BookLine[], record: StatRecord, taken: ReadonlySet<number>): StatRecord {
  const at = record.lines.findIndex((index) => taken.has(index));
  if (at < 0 || record.nameLines.some((index) => taken.has(index))) return record;
  const body = record.lines.slice(0, at);
  const all = [...record.nameLines, ...body];
  const frame = unionAll(all.flatMap((index) => (lines[index] && lines[index].page === record.anchor.page ? [lines[index].bbox] : [])));
  return { ...record, lines: body, pages: [...new Set(all.flatMap((index) => lines[index]?.page ?? []))].sort((a, b) => a - b), ...(frame ? { frame } : {}) };
}

/** Detection with the taught records read beside its own: each in the place of a record of its name, the rest after them, each kind detection has not a statblock kind of its own. */
export function withTaughtRecords(lines: readonly BookLine[], detection: Detection, records: readonly StatRecord[]): Detection {
  if (records.length === 0) return detection;
  const replacing = new Map(records.map((record) => [record.id, record]));
  const known = new Set(detection.records.map((record) => record.id));
  const kinds = new Map<string, StatRecord[]>();
  const ids = new Set(detection.variants.map((variant) => variant.id));
  for (const record of records) if (!ids.has(record.variant)) kinds.set(record.variant, [...(kinds.get(record.variant) ?? []), record]);
  const variants: Variant[] = [...kinds].map(([id, own]) => ({
    id,
    shape: 'block',
    start: lines[own[0]?.nameLines[0] ?? -1]?.look ?? '',
    signature: [],
    records: own.length,
    statblock: true,
    reasons: ['Taught by the statblocks the user boxed.'],
  }));
  return {
    ...detection,
    records: [...detection.records.map((record) => replacing.get(record.id) ?? record), ...records.filter((record) => !known.has(record.id))],
    variants: [...detection.variants, ...variants],
  };
}
