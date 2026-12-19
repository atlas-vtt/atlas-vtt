import type { BookLine, Detection, StatRecord } from '../../src/detect/detectTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import type { UnknownSetup } from './unknownRun';
import { wanted, type UnknownStatblock } from './unknownTruth';

/**
 * What a perfect segmentation would hand the reader: the book with detection's records replaced by
 * the statblocks the user wants, each the book's lines inside its required parts, its name the
 * leading lines that spell one of its accepted names, all of one kind. The oracle teaches this book,
 * so what it reads is the ceiling of the rules' reading, not of any detection. And the truth itself
 * as a reading, which the scoring must give full marks.
 */

const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

function inside(line: BookLine, truth: UnknownStatblock): boolean {
  const [x0, y0, x1, y1] = line.bbox;
  const x = (x0 + x1) / 2;
  const y = (y0 + y1) / 2;
  return truth.parts.some((part) => part.page === line.page && x >= part.rect[0] && x <= part.rect[2] && y >= part.rect[1] && y <= part.rect[3]);
}

function recordOf(lines: readonly BookLine[], truth: UnknownStatblock): StatRecord | null {
  const own = lines.filter((line) => line.text.trim() && inside(line, truth));
  const names = truth.names.map(squash);
  const spells = (line: BookLine): boolean => squash(line.text).length > 0 && names.some((name) => name.includes(squash(line.text)));
  const leading = own.slice(0, Math.max(0, own.findIndex((line) => !spells(line))));
  const named = leading.length > 0 ? leading : own.filter(spells);
  const nameLines = named.length > 0 ? named : own.slice(0, 1);
  const first = nameLines[0];
  const span = first?.spans[0];
  if (!first || !span) return null;
  return {
    id: span.id,
    key: `truth:${truth.id}`,
    name: nameLines.map((line) => line.text).join(' '),
    nameSpan: span.id,
    pages: [...new Set(own.map((line) => line.page))],
    anchor: { page: first.page, bbox: first.bbox },
    variant: 'truth',
    shape: 'block',
    nameLines: nameLines.map((line) => line.index),
    lines: own.filter((line) => !nameLines.includes(line)).map((line) => line.index),
    detection: { score: 1, reasons: ['truth'] },
  };
}

/** The setup with the truth as detection's records; step 0 stays the product's own. */
export function withTruthRecords(setup: UnknownSetup): UnknownSetup {
  const { lines, detection } = setup.book.laidOut;
  const records = wanted(setup.truth).flatMap((truth) => recordOf(lines, truth) ?? []);
  const start = lines[records[0]?.nameLines[0] ?? -1]?.look ?? '';
  const truthDetection: Detection = { ...detection, records, others: [], variants: [{ id: 'truth', shape: 'block', start, signature: [], records: records.length, statblock: true, reasons: ['truth'] }] };
  return { ...setup, book: new TeachingBook({ ...setup.book.laidOut, detection: truthDetection }) };
}

/** The truth as the reading a perfect reader would give: each statblock framed by its parts, its first accepted name and reading of every value. */
export function truthReading(statblocks: readonly UnknownStatblock[]): ReadStatblock[] {
  return statblocks.filter((truth) => truth.optional === null).map((truth, index) => {
    const [first, ...rest] = truth.parts;
    const values = Object.fromEntries([...Object.entries(truth.fields), ...Object.entries(truth.anyOf).map(([key, readings]): [string, unknown] => [key, readings[0]])]);
    return { id: `truth-${index}`, page: first?.page ?? 0, rect: first?.rect ?? [0, 0, 0, 0], ...(rest.length > 0 ? { furtherParts: rest } : {}), fields: { ...values, name: truth.names[0] } as ReadStatblock['fields'], doubts: [] };
  });
}
