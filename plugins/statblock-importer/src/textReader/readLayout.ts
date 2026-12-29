import { parseTemplate } from '../atlasModel/statblocks/format/parseTemplate';
import { detectRecords } from '../detect/detectRecords';
import type { BookLine, Detection } from '../detect/detectTypes';
import { recordPlace } from '../detect/recordPlace';
import { isBuiltInProfileId } from '../profiles/profileValidation';
import { BookReader } from './bookReader';
import type { BookMapping } from './model/bookMapping';
import { applyProfile } from './profile/applyProfile';
import { factsFromDetection, type BookFacts } from './profile/bookFacts';
import { matchProfile, matchProfiles } from './profile/profileMatch';
import type { BookSchema } from '../ownSchema/bookSchemaRecord';
import type { ReadingProfile } from '../profiles/profileTypes';
import { bookTemplate, textStatblocks } from './textStatblocks';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import { rankTemplates } from './template/rankTemplates';
import type { RecordReadings } from './align/recordReadings';

/**
 * A Book's lines read in the layout a reading profile knows: its records found, the Book recognised
 * against the profiles, each kind of statblock read into the template that reads most of it with the
 * profile's rules, and every record handed back as a statblock on its page. A Book no profile knows
 * is read by the rules alone (`rulesReading`), which is also what teaching starts from. Pure;
 * nothing is kept.
 */

export interface TemplateInput {
  /** Template file text or JSON value, built-ins included. */
  readonly json: unknown;
}

/** What a Book's text was read into: the template of most of its statblocks, and the statblocks. */
export interface LayoutRead {
  readonly template: string | null;
  readonly statblocks: ReadStatblock[];
  /** The templates made of the Book itself, which each statblock names its own of; absent for a Book read into the vault's. */
  readonly schema?: BookSchema;
}

/** Each kind of statblock (a variant) and the template that reads most of it. */
function bestTemplates(reader: BookReader, templates: readonly TemplateInput[]): Record<string, string> {
  const parts = templates.flatMap((input) => {
    const parsed = parseTemplate(input.json, { allowBuiltIn: true });
    return parsed.template ? [reader.setTemplate(parsed.template)] : [];
  });
  const picked: Record<string, string> = {};
  for (const variant of reader.detection.variants) {
    if (!variant.statblock) continue;
    const best = rankTemplates({ lines: reader.lines, detection: reader.detection, variant, records: reader.recordsOf(variant.id), memo: reader.memo }, parts)[0];
    if (best && best.score > 0) picked[variant.id] = best.templateId;
  }
  return picked;
}

/** A Book's records read by the rules alone: each kind in the template that reads most of it, and the mapping the rules derive. */
export interface RulesReading {
  readonly reader: BookReader;
  /** The template each kind of statblock (a variant) was read into. */
  readonly templates: Readonly<Record<string, string>>;
  readonly mapping: BookMapping;
}

/** `memo` holds readings of records of these `lines` that an earlier reading made, for this one to use and add to. */
export function rulesReading(lines: readonly BookLine[], templates: readonly TemplateInput[], detection: Detection = detectRecords(lines), memo?: RecordReadings): RulesReading {
  const reader = new BookReader(lines, detection, memo);
  const assigned = bestTemplates(reader, templates);
  return { reader, templates: assigned, mapping: reader.derive((variant) => assigned[variant] ?? null) };
}

/** Every record of the reading read with `mapping` (the rules' own unless given), as statblocks on their pages. */
export function layoutRead(reading: RulesReading, mapping: BookMapping = reading.mapping): LayoutRead {
  const { reader, templates } = reading;
  const { lines, detection } = reader;
  const records = {
    order: detection.records.map((record) => record.id),
    results: reader.apply(mapping),
    places: Object.fromEntries(detection.records.map((record) => [record.id, recordPlace(lines, record)])),
    templates,
  };
  return { template: bookTemplate(records), statblocks: textStatblocks(records) };
}

/**
 * The rules' mapping of `reading` with `profile`'s rules set on the kinds of statblock that read as its own. The labels
 * of the profile's field order the book does not print often enough to learn come in only from a profile that comes
 * with the importer, and name a field only where a stat line can stand (`segmentLine`). A profile taught from one book
 * holds that book's words.
 */
export function profiledMapping(reading: RulesReading, profile: ReadingProfile, facts: BookFacts): BookMapping {
  const match = matchProfile(profile, facts);
  const orderLabels = (): boolean => isBuiltInProfileId(profile.id);
  return match.variants.length ? applyProfile(reading.mapping, profile, match, (id) => reading.reader.templatePartsOf(id), orderLabels).mapping : reading.mapping;
}

/** The detected kinds `known` reads as its statblocks, and those it passes over as none. */
export function layoutKinds(known: ReadingProfile | null, facts: BookFacts): { readonly reads: ReadonlySet<string>; readonly passes: ReadonlySet<string> } {
  const reads = new Set<string>();
  const passes = new Set<string>();
  for (const pair of known ? matchProfile(known, facts).variants : []) {
    const own = known?.variants.find((each) => each.id === pair.profileVariant);
    if (own) (own.skipped ? passes : reads).add(pair.variant);
  }
  return { reads, passes };
}

/**
 * The mapping of `reading` as `readLayout` reads it with `known` (`null`: the rules alone), with `taught`'s rules set on
 * the kinds `known` reads as none of its statblocks: what the user's boxes and answers taught reads the kinds no layout
 * knows and changes nothing a layout reads.
 */
export function taughtMapping(reading: RulesReading, known: ReadingProfile | null, taught: ReadingProfile | null, facts: BookFacts): BookMapping {
  const read = known ? profiledMapping(reading, known, facts) : reading.mapping;
  if (!taught) return read;
  const { reads } = layoutKinds(known, facts);
  const match = matchProfile(taught, facts);
  const left = { ...match, variants: match.variants.filter((pair) => !reads.has(pair.variant)) };
  return left.variants.length ? applyProfile(read, taught, left, (id) => reading.reader.templatePartsOf(id)).mapping : read;
}

/** The profile among `profiles` that knows the Book best; `null` where none does. */
export function knownProfile(profiles: readonly ReadingProfile[], facts: BookFacts): ReadingProfile | null {
  const known = matchProfiles(profiles, facts).best;
  return profiles.find((entry) => entry.id === known?.profileId) ?? null;
}

/** What a caller that keeps the Book worked out of it already, so it is not worked out again. */
export interface KnownOfBook {
  readonly detection?: Detection;
  readonly facts?: BookFacts;
  readonly reading?: RulesReading;
}

/**
 * The Book read in the layout a profile knows, else by the rules alone; `null` where the rules read
 * no statblock in it either, which leaves the Book to the scan reader.
 */
export function readLayout(lines: readonly BookLine[], profiles: readonly ReadingProfile[], templates: readonly TemplateInput[], known: KnownOfBook = {}): LayoutRead | null {
  const detection = known.detection ?? detectRecords(lines);
  const facts = known.facts ?? factsFromDetection(lines, detection);
  const reading = known.reading ?? rulesReading(lines, templates, detection);
  const profile = knownProfile(profiles, facts);
  const read = layoutRead(reading, profile ? profiledMapping(reading, profile, facts) : reading.mapping);
  return profile || read.statblocks.length > 0 ? read : null;
}
