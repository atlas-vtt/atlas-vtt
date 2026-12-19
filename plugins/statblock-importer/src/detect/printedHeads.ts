import type { BookLine } from './detectTypes';
import { recordBody } from './recordBounds';
import type { RecordStart } from './recordStarts';
import { normKey } from './textNorm';
import { namesAnyStat } from './variants';

/**
 * A heading the records of a book print word for word inside themselves (the same title over each
 * record's list of abilities) looks like a name in its own style, but it starts no record: its
 * lines are the end of the record above it. Told by repetition, as no name recurs so often, and by
 * what follows it: no hit points, armour or rating, which a record that merely shares its name
 * with others (the same monster in several rooms) still has.
 */

/** Starts sharing one text that make it a printed heading. */
const PRINTED_BY = 3;

export function withoutPrintedHeads(lines: readonly BookLine[], starts: readonly RecordStart[], labels: readonly (readonly string[] | undefined)[], isName: (line: BookLine) => boolean): RecordStart[] {
  const textOf = (start: RecordStart): string => normKey(start.nameLines.map((at) => lines[at]?.text ?? '').join(' '));
  const counts = new Map<string, number>();
  for (const start of starts) counts.set(textOf(start), (counts.get(textOf(start)) ?? 0) + 1);
  return starts.filter((start, index) => {
    if ((counts.get(textOf(start)) ?? 0) < PRINTED_BY) return true;
    const next = starts[index + 1]?.line ?? lines.length;
    const body = recordBody(lines, start.nameLines, next, isName).lines;
    return namesAnyStat(new Set([...start.labels, ...[...start.nameLines, ...body].flatMap((at) => labels[at] ?? [])]));
  });
}
