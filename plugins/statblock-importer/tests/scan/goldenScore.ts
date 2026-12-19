/**
 * A book's reading held to hand-checked statblocks, field by field. The same statblocks stand in
 * several books, so a record is matched to its truth by name, and only once.
 *
 * The truth of another printing is not this book's in every field: a list of known differences
 * (`knownDifferences.ts`) says what the page prints where it is not the truth's, and a field that
 * reads as the page prints is then no error of the reading.
 */

/** One field of a matched record that is not the truth's. */
export interface FieldDifference {
  /** The record's name as the truth spells it. */
  readonly statblock: string;
  /** `actions.desc`, `actions#count`, `ac`, `bonus_actions+extra` … */
  readonly field: string;
  /** The entry's name as the truth spells it, for a field of one entry. */
  readonly entry?: string;
  readonly ours: unknown;
  readonly golden: unknown;
}

export interface GoldenScore {
  /** Records whose name is one of the truth's. */
  readonly matched: number;
  readonly truths: number;
  /** Records with a name the truth does not have. */
  readonly unknown: number;
  readonly fieldsRight: number;
  readonly fields: number;
  /** Matched records with every field right. */
  readonly whollyRight: number;
  /** Per field: how many were wrong, of how many. */
  readonly wrong: Readonly<Record<string, string>>;
  /** Every field that is not the truth's, counts of entries included. */
  readonly differences: readonly FieldDifference[];
  /** The names of the matched records, as the truth spells them. */
  readonly names: readonly string[];
}

type Fields = Readonly<Record<string, unknown>>;

export function keyOf(name: unknown): string {
  return (typeof name === 'string' ? name : '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Text without the differences that are no misreading: quotes, dashes, spacing, and the space the
 * truth keeps where its own source broke a line after a number's hyphen ("30- foot").
 */
export function plain(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value.normalize('NFKC').replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/[−–—]/g, '-')
    .replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/(\d)- (?=[a-z])/g, '$1-').trim().replace(/^\. /, '');
}

export function same(a: unknown, b: unknown): boolean {
  const text = (value: unknown): string | undefined => JSON.stringify(value, (_, inner: unknown) => plain(inner));
  return text(a) === text(b);
}

function isEntry(value: unknown): value is { name: unknown; desc: unknown } {
  return typeof value === 'object' && value !== null && 'name' in value;
}

function entriesOf(value: unknown): { name: unknown; desc: unknown }[] {
  return Array.isArray(value) ? value.filter(isEntry) : [];
}

/** A statblock as scored: its values by key. */
export interface Scored {
  readonly fields: Fields;
}

export function scoreAgainstGolden(records: readonly Scored[], truth: ReadonlyMap<string, Fields>): GoldenScore {
  const tally = new Map<string, { right: number; all: number }>();
  const bump = (field: string, right: boolean): void => {
    const entry = tally.get(field) ?? { right: 0, all: 0 };
    tally.set(field, { right: entry.right + (right ? 1 : 0), all: entry.all + 1 });
  };
  const names = new Map<string, string>();
  const differences: FieldDifference[] = [];
  let unknown = 0;
  let whollyRight = 0;
  for (const record of records) {
    const fields: Fields = { ...record.fields };
    const name = keyOf(fields.name);
    const want = truth.get(name);
    if (!want) {
      unknown++;
      continue;
    }
    if (names.has(name)) continue;
    const statblock = typeof want.name === 'string' ? want.name : String(fields.name);
    names.set(name, statblock);
    let allRight = true;
    const judge = (field: string, right: boolean, ours: unknown, golden: unknown, entry?: string): void => {
      bump(field, right);
      if (right) return;
      differences.push({ statblock, field, ...(entry === undefined ? {} : { entry }), ours, golden });
      if (!field.endsWith('.name')) allRight = false;
    };
    for (const [field, wanted] of Object.entries(want)) {
      if (Array.isArray(wanted) && isEntry(wanted[0])) {
        const got = entriesOf(fields[field]);
        judge(`${field}#count`, got.length === wanted.length, got.map((entry) => entry.name), entriesOf(wanted).map((entry) => entry.name));
        for (const entry of entriesOf(wanted)) {
          const twin = got.find((candidate) => keyOf(candidate.name) === keyOf(entry.name));
          judge(`${field}.name`, twin !== undefined && same(twin.name, entry.name), twin?.name, entry.name, String(entry.name));
          judge(`${field}.desc`, twin !== undefined && same(twin.desc, entry.desc), twin?.desc, entry.desc, String(entry.name));
        }
      } else judge(field, same(fields[field], wanted), fields[field], wanted);
    }
    for (const field of Object.keys(fields)) {
      if (!(field in want) && field !== 'legendary_description') judge(`${field}+extra`, false, fields[field], undefined);
    }
    if (allRight) whollyRight++;
  }
  let fieldsRight = 0;
  let fieldCount = 0;
  const wrong: Record<string, string> = {};
  for (const [field, { right, all }] of tally) {
    if (right < all) wrong[field] = `${all - right}/${all}`;
    if (field.includes('#')) continue;
    fieldsRight += right;
    fieldCount += all;
  }
  return { matched: names.size, truths: truth.size, unknown, fieldsRight, fields: fieldCount, whollyRight, wrong, differences, names: [...names.values()] };
}

/** The statblocks of a golden file that are monsters, by name. */
export function monsterTruth(golden: { readonly statblocks: readonly { readonly name: string; readonly variant: string; readonly fields: Fields }[] }): Map<string, Fields> {
  return new Map(golden.statblocks.filter((statblock) => statblock.variant === 'monster').map((statblock) => [keyOf(statblock.name), statblock.fields]));
}
