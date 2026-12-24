import type { StatRecord } from '../../../detect/detectTypes';
import { detailDoubt } from '../../../scanJob/doubtKind';
import type { ReadStatblock } from '../../../scanJob/scanJobTypes';
import type { BookMapping } from '../../model/bookMapping';
import type { RecordReading } from '../../align/readingTypes';
import type { RecordResult } from '../../fill/fillTypes';
import type { RulesReading } from '../../readLayout';
import type { BoxedStatblock } from '../boxes/boxTypes';
import { bestRecord } from '../boxes/learnFromBoxes';
import type { TeachingBook } from '../teachingBook';
import { fixOutcomes } from './fixOutcomes';
import type { FixBook, FixLearning, FixOutcome, FoundFrame, PlacedFix, SetValue } from './fixTypes';



/**
 * The fixes' part of a step of teaching: what a fix learner reads the Book with, and what it learnt
 * laid over the statblocks read: the spreads that still carry (`liveSpreads`) filling statblocks of a
 * kind that lack the field, then each fix's own value on its own statblock. Pure.
 */

export function fixBook(taught: TeachingBook, reading: RulesReading, mapping: BookMapping, found: readonly FoundFrame[]): FixBook {
  const counts = new Map<string, number>();
  for (const record of reading.reader.detection.records) {
    const template = reading.templates[record.variant];
    if (template) counts.set(template, (counts.get(template) ?? 0) + 1);
  }
  const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const { lines } = taught.boxes;
  const kind = (record: StatRecord | null): string | null => (record ? reading.templates[record.variant] ?? `kind:${record.variant}` : null);
  // Each kind read once per step and per set of rules: the gate reads every record of a kind with the rules of every fix.
  const readings = new Map<string, { readonly records: ReadonlyMap<string, RecordReading>; readonly labels: ReadonlyMap<string, number> }>();
  const readingsOf = (record: StatRecord): { readonly records: ReadonlyMap<string, RecordReading>; readonly labels: ReadonlyMap<string, number> } | undefined => {
    if (!readings.has(record.variant)) {
      const variant = mapping.variants.find((each) => each.id === record.variant);
      const read = variant ? reading.reader.readingsOf(variant) : null;
      readings.set(record.variant, {
        records: new Map((read?.readings ?? []).map((each) => [each.record, each])),
        labels: new Map([...(read?.vocabulary.values() ?? [])].map((stats) => [stats.label, stats.records])),
      });
    }
    return readings.get(record.variant);
  };
  const results = new WeakMap<BookMapping, Map<string, ReadonlyMap<string, RecordResult>>>();
  return {
    kind,
    lines,
    letters: (line) => taught.letters(line),
    reading,
    mapping,
    prefixes: taught.fixPrefixes(reading, mapping, found),
    template: (record) => (record ? reading.templates[record.variant] : most) ?? null,
    field: (record, key) => {
      const template = record ? reading.templates[record.variant] : most;
      return template ? reading.reader.templatePartsOf(template)?.model.fields.get(key) : undefined;
    },
    recordReading: (record) => readingsOf(record)?.records.get(record.id) ?? null,
    labelRecords: (record, label) => readingsOf(record)?.labels.get(label) ?? 0,
    read: (rules, record) => {
      const kinds = results.get(rules) ?? new Map<string, ReadonlyMap<string, RecordResult>>();
      results.set(rules, kinds);
      if (!kinds.has(record.variant)) {
        const variant = rules.variants.find((each) => each.id === record.variant);
        kinds.set(record.variant, new Map((variant ? taught.kindResults(reading, variant) : []).map((each) => [each.record, each])));
      }
      return kinds.get(record.variant)?.get(record.id) ?? null;
    },
  };
}

/** The statblock with a value the user set in place of what was read; `null` takes it away. */
function withValue(statblock: ReadStatblock, { key, value }: SetValue): ReadStatblock {
  const { [key]: _old, ...fields } = statblock.fields;
  const doubts = statblock.doubts.filter((doubt) => !doubt.paths.some((path) => path === key || path.startsWith(`${key}.`)));
  return { ...statblock, fields: value === null ? fields : { ...fields, [key]: value }, doubts };
}

/**
 * The statblocks with a doubt on each value a fix's rule reads in another detection kind than the fixed statblock's,
 * read there otherwise than before the fixes: the rule was carried to every kind of the template, and a kind that sets
 * one line more may read another piece. A kind whose own statblock a rule of that field was made on is left alone.
 */
function doubtedAcrossKinds(book: FixBook, statblocks: readonly ReadStatblock[], found: readonly FoundFrame[], fixes: readonly PlacedFix[], ruled: ReadonlySet<number>): ReadStatblock[] {
  const rules = fixes.flatMap(({ fix, record }, index) => (ruled.has(index) && record ? [{ key: fix.key, variant: record.variant, kind: book.kind(record) }] : []));
  return statblocks.map((statblock, index) => {
    const record = found[index]?.record;
    if (!record) return statblock;
    const keys = new Set(rules.filter((rule) => rule.kind === book.kind(record)).map((rule) => rule.key));
    const carried = [...keys].filter((key) => {
      const value = statblock.fields[key];
      const ownKind = rules.some((rule) => rule.key === key && rule.variant === record.variant);
      return !ownKind && value !== undefined && JSON.stringify(value) !== JSON.stringify(book.read(book.mapping, record)?.fields[key]?.value);
    });
    return carried.length === 0 ? statblock : { ...statblock, doubts: [...statblock.doubts, ...carried.map((key) => detailDoubt('field-check', key))] };
  });
}

/** The statblocks read with what the fixes taught laid over them, and what became of each fix. */
export function applyFixes(book: FixBook, read: readonly ReadStatblock[], found: readonly FoundFrame[], fixes: readonly PlacedFix[], learnt: FixLearning): { statblocks: ReadStatblock[]; outcomes: FixOutcome[] } {
  const frames = found.map((each) => each.frame);
  const at = (statblock: BoxedStatblock): number | null => bestRecord(statblock, frames);
  const statblocks = doubtedAcrossKinds(book, read, found, fixes, learnt.ruled);
  const outcomes = fixOutcomes(book, fixes, learnt, statblocks, at);
  for (const value of learnt.values) {
    const index = at(value.statblock);
    const statblock = index === null ? undefined : statblocks[index];
    if (index !== null && statblock) statblocks[index] = withValue(statblock, value);
  }
  return { statblocks, outcomes };
}
