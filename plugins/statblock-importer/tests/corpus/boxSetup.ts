import type { BookLine, StatRecord } from '../../src/detect/detectTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import { applyProfile } from '../../src/textReader/profile/applyProfile';
import { matchProfile, matchProfiles } from '../../src/textReader/profile/profileMatch';
import { rulesReading, type TemplateInput } from '../../src/textReader/readLayout';
import type { BoxBook } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import type { GoldenStatblock, HarnessBook } from './corpusBooks';
import { goldenBoxes, type GoldenBox } from './goldenBoxes';
import { matchGolden } from './matchGolden';
import { loadTemplate, templateChoice, type TemplateFields } from './scoreFields';

/**
 * One Book of the corpus made ready for box teaching: its lines and detection as the worker holds
 * them, every profile that knows it hidden (the oracle's profile is the best of them), the truth's
 * statblocks boxed in book order, and how a taught profile's reading is scored. A profile is read
 * as the product reads a known layout (`applyProfile` on the rules' mapping, each kind in the
 * template the user keeps), keeping only the kinds the profile reads as its own.
 */

export interface BoxSetup {
  readonly book: BoxBook;
  readonly pages: number;
  /** The truth's statblocks in book order. */
  readonly truths: readonly GoldenBox[];
  /** The profile that knows the Book best, hidden from the learners: the oracle's. */
  readonly known: ReadingProfile | null;
  readonly hidden: number;
  readonly recordOf: (golden: GoldenStatblock) => StatRecord | undefined;
  readonly fieldsOf: (golden: GoldenStatblock) => TemplateFields | undefined;
  /** Each record a profile reads, by record id; read once per distinct profile. */
  readonly readWith: (profile: ReadingProfile) => ReadonlyMap<string, RecordResult>;
}

export function boxSetup(lines: readonly BookLine[], pages: number, statblocks: readonly GoldenStatblock[], harness: HarnessBook, templates: readonly TemplateInput[]): BoxSetup {
  const detection = detectRecords(lines);
  const book = boxBookOf(lines, detection);
  const knowing = BUILT_IN_PROFILES.filter((profile) => matchProfile(profile, book.facts).matched);
  const best = matchProfiles(knowing, book.facts).best;
  const reading = rulesReading(lines, templates, detection);
  const { reader } = reading;
  const matched = matchGolden(statblocks, detection.records);
  const records = new Map(matched.pairs.map((pair) => [pair.golden, pair.record]));
  const choice = templateChoice(matched, harness, reader);
  const base = reader.derive((variant) => choice.get(variant) ?? null);
  const partsOf = (templateId: string): ReturnType<typeof reader.templatePartsOf> => reader.templatePartsOf(templateId);
  const fieldsOf = (golden: GoldenStatblock): TemplateFields | undefined => {
    const record = records.get(golden);
    const chosen = record ? choice.get(record.variant) : undefined;
    if (chosen) return partsOf(chosen)?.model.fields;
    const template = loadTemplate(harness.templates[golden.variant] ?? '');
    if (!template) return undefined;
    return (partsOf(template.id) ?? reader.setTemplate(template)).model.fields;
  };
  const read = new Map<string, ReadonlyMap<string, RecordResult>>();
  const readWith = (profile: ReadingProfile): ReadonlyMap<string, RecordResult> => {
    const key = JSON.stringify(profile);
    const known = read.get(key);
    if (known) return known;
    const match = matchProfile(profile, book.facts);
    const own = new Set(match.matched ? match.variants.map((pair) => pair.variant) : []);
    const { mapping } = applyProfile(base, profile, match, partsOf);
    const results = new Map(reader.apply({ variants: mapping.variants.filter((variant) => own.has(variant.id)) }).map((result) => [result.record, result]));
    read.set(key, results);
    return results;
  };
  return {
    book,
    pages,
    truths: [...goldenBoxes(lines, statblocks)].sort((a, b) => a.at - b.at),
    known: knowing.find((profile) => profile.id === best?.profileId) ?? null,
    hidden: knowing.length,
    recordOf: (golden) => records.get(golden),
    fieldsOf,
    readWith,
  };
}
