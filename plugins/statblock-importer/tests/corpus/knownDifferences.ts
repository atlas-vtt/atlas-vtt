import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { keyOf, same, type FieldDifference, type Scored } from '../scan/goldenScore';
import { corpusDir } from './corpusBooks';

/**
 * Where a scanned book is known not to print what its truth says: the truth is another printing's
 * (the System Reference Document for a bestiary of the same rules), and has slips of its own. The list lives in
 * the corpus folder (`scan-lab/known-differences.<book>.json`), never in the repository, since it
 * quotes the book.
 *
 * Each difference was looked at once and given a class: the book prints something else (`book`), the
 * truth is wrong (`golden`), or the reading is (`ours`, with the kind of slip). `printed` is what
 * the page shows for the field; a field that reads so is no error of the reading, whatever the
 * truth says.
 */

export interface KnownDifference {
  readonly statblock: string;
  readonly field: string;
  readonly entry?: string;
  readonly class: 'book' | 'golden' | 'ours';
  /** For a slip of ours: `character`, `apostrophe-hyphen`, `word-split-join`, `number`, `structure`, `name`, `other`. */
  readonly kind?: string;
  /** What the page prints for the field, where that was made sure of; null where it prints nothing. */
  readonly printed?: unknown;
  /** The name the book prints an entry under, where the truth has it under another: the field is then read from that entry. */
  readonly as?: string;
  /** How it was made sure of: `layer` (the embedded layer and the recogniser agree word for word) or `page` (read off the rendered page). */
  readonly evidence?: string;
  readonly note?: string;
}

export interface KnownDifferences {
  readonly book: string;
  readonly differences: readonly KnownDifference[];
}

export function knownDifferencesFile(book: string): string {
  return path.join(corpusDir(), 'scan-lab', `known-differences.${book}.json`);
}

/** The known differences of a book, or null where none were written down. */
export function knownDifferences(book: string): KnownDifferences | null {
  const file = knownDifferencesFile(book);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as KnownDifferences : null;
}

export function differenceKey(difference: Pick<FieldDifference, 'statblock' | 'field' | 'entry'>): string {
  return `${keyOf(difference.statblock)}|${difference.field}|${keyOf(difference.entry ?? '')}`;
}

function byKeyOf(known: KnownDifferences | null): Map<string, KnownDifference> {
  return new Map((known?.differences ?? []).map((difference) => [differenceKey(difference), difference]));
}

/** The class a difference is counted under: `ours` with the kind of slip, `unclassified` where the list lacks it. */
function classLabel(entry: KnownDifference | undefined): string {
  if (!entry) return 'unclassified';
  return entry.class === 'ours' ? `ours:${entry.kind ?? 'other'}` : entry.class;
}

/** What a record reads for a field of a known difference: the field itself, or that field of the entry the book names otherwise. */
function readAs(difference: FieldDifference, known: KnownDifference, records: readonly Scored[]): unknown {
  if (known.as === undefined) return difference.ours ?? null;
  const [section, part] = difference.field.split('.');
  const record = records.find((candidate) => keyOf(candidate.fields.name) === keyOf(difference.statblock));
  const entries: unknown = record && section ? record.fields[section] : undefined;
  const entry = Array.isArray(entries) ? (entries as Readonly<Record<string, unknown>>[]).find((candidate) => candidate.name === known.as) : undefined;
  return (part ? entry?.[part] : undefined) ?? null;
}

/**
 * The differences that are errors of the reading: all but those that read as the page is known to
 * print. `records` are the book's records, in which an entry the book names otherwise is looked up.
 */
export function errorsOfOurs(differences: readonly FieldDifference[], known: KnownDifferences | null, records: readonly Scored[] = []): FieldDifference[] {
  const byKey = byKeyOf(known);
  return differences.filter((difference) => {
    const entry = byKey.get(differenceKey(difference));
    return !(entry && entry.printed !== undefined && same(readAs(difference, entry, records), entry.printed));
  });
}

/** How many differences each class of the list holds; a difference not in the list counts as `unclassified`. */
export function classTotals(differences: readonly FieldDifference[], known: KnownDifferences | null): Record<string, number> {
  const byKey = byKeyOf(known);
  const totals: Record<string, number> = {};
  for (const difference of differences) {
    const label = classLabel(byKey.get(differenceKey(difference)));
    totals[label] = (totals[label] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(totals).sort(([a], [b]) => a.localeCompare(b)));
}
