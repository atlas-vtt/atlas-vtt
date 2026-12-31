import type { StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { accepted, keysOf } from '../unknownScore';
import type { UnknownStatblock } from '../unknownTruth';

/**
 * A statblock's truth as single values that name no template: a number, a line, one score, one pair of
 * a list, one named entry. Each knows the labels the book prints for it (kept beside the measure,
 * written from the page): `undefined` where nobody looked, a list with null where none is printed.
 */

export type AtomKind = 'name' | 'value' | 'score' | 'pair' | 'entry';

export interface Atom {
  readonly key: string;
  readonly kind: AtomKind;
  /** Accepted values; an entry's text. */
  readonly values: readonly string[];
  /** An entry's or a pair's own name. */
  readonly own: string | null;
  /** The labels the book prints for it. */
  readonly labels: readonly (string | null)[] | undefined;
  /** A long text by how it begins and ends and how many words it has. */
  readonly brief?: { readonly first: string; readonly last: string; readonly words: number } | undefined;
  /** Its maker saw that it can be read otherwise: right it counts, wrong it is left out. */
  readonly doubtful?: boolean;
}

export type PrintedLabels = Readonly<Record<string, readonly (string | null)[] | null>>;

type Named = Readonly<Record<string, unknown>>;

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : value === null || value === undefined ? '' : JSON.stringify(value);
}

const isRecord = (value: unknown): value is Named => typeof value === 'object' && value !== null && !Array.isArray(value);
const isEntry = (value: unknown): value is Named => isRecord(value) && ('name' in value) && ('desc' in value || 'text' in value);

function pairsOf(value: unknown): [string, unknown][] {
  const records: unknown[] = Array.isArray(value) ? value : [value];
  return records.flatMap((record) => (isRecord(record) ? Object.entries(record) : []));
}

/** The atoms of each accepted reading of a key; readings of a whole list are kept apart, the best one counts. */
export function atomsOf(truth: UnknownStatblock, template: StatblockTemplate | null, labels: PrintedLabels): Atom[][][] {
  return keysOf(truth).map((key): Atom[][] => {
    const readings = accepted(truth, key);
    const given = labels[key];
    const printed = given === undefined ? undefined : given ?? [null];
    if (key === 'name') return [[{ key, kind: 'name', values: truth.names, own: null, labels: undefined }]];
    const field = template?.fields.find((each) => each.key === key);
    const single: string[] = [];
    const lists: Atom[][] = [];
    for (const reading of readings) {
      if (Array.isArray(reading) && reading.length > 0 && reading.every(isEntry)) {
        lists.push(reading.map((entry) => ({ key, kind: 'entry', values: [textOf(entry.desc ?? entry.text)], own: textOf(entry.name), labels: undefined })));
      } else if (Array.isArray(reading) && reading.length > 0 && reading.every((each) => typeof each === 'number')) {
        lists.push(reading.map((score, at) => ({ key: `${key}.${field?.slots?.[at] ?? at + 1}`, kind: 'score', values: [String(score)], own: null, labels: [field?.slots?.[at] ?? null] })));
      } else if (isRecord(reading) || (Array.isArray(reading) && reading.length > 0 && reading.every(isRecord))) {
        lists.push(pairsOf(reading).map(([name, value]) => ({ key, kind: 'pair', values: [textOf(value)], own: name, labels: printed })));
      } else if (Array.isArray(reading)) single.push(reading.map(textOf).join(', '), reading.map(textOf).join(' '));
      else single.push(textOf(reading));
    }
    return [...lists, ...(single.length > 0 ? [[{ key, kind: 'value', values: single, own: null, labels: printed } satisfies Atom]] : [])];
  });
}
