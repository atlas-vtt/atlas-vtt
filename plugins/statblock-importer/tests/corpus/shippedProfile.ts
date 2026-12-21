import { createHash } from 'node:crypto';
import { lineStream } from '../../src/detect/bookPages';
import { detectRecords } from '../../src/detect/detectRecords';
import { BookReader } from '../../src/textReader/bookReader';
import { bookStyles, bookSuspects } from '../../src/pipeline/bookContext';
import { applyProfile } from '../../src/textReader/profile/applyProfile';
import { factsFromDetection, factsFromStyles } from '../../src/textReader/profile/bookFacts';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { glyphRulesOf } from '../../src/profiles/profileGlyphs';
import { matchProfiles } from '../../src/textReader/profile/profileMatch';
import type { CorpusBook, Golden, HarnessBook } from './corpusBooks';
import { matchGolden } from './matchGolden';
import { readCorpusBookWith } from './readCorpusBook';
import { emptyScore, readerFields, scoreResults, templateChoice, type FieldScore } from './scoreFields';

/**
 * "Fields with the shipped profile, zero teaching" (plan §12.3): a book read as the importer reads
 * it with nothing confirmed. The pages are laid out with the glyphs of the profile the fonts
 * recognise first, the profile the book is then recognised as (among all shipped ones) is applied
 * to the mapping the rules derive, and every record is scored, seeds included. Only the templates
 * are the harness's, as the GM picks them in the Template step.
 */

const TAG = `shipped-${createHash('sha256').update(JSON.stringify(BUILT_IN_PROFILES.map((profile) => profile.glyphs))).digest('hex').slice(0, 10)}`;

export interface ShippedRun {
  /** Which profile the book was recognised as, and its score, as a sentence. */
  readonly recognised: string;
  readonly score: FieldScore | null;
  readonly ms: number;
}

export async function readWithShippedProfile(book: CorpusBook, harness: HarnessBook, golden: Golden): Promise<ShippedRun> {
  const read = await readCorpusBookWith(book.path, TAG, (summaries) => {
    const first = matchProfiles(BUILT_IN_PROFILES, factsFromStyles(bookStyles(summaries))).best;
    const profile = BUILT_IN_PROFILES.find((entry) => entry.id === first?.profileId);
    return profile ? glyphRulesOf(profile, bookSuspects(summaries)) : [];
  });
  const lines = lineStream(read.pages);
  const detection = detectRecords(lines);
  const started = performance.now();
  const result = matchProfiles(BUILT_IN_PROFILES, factsFromDetection(lines, detection));
  const best = result.best;
  const profile = BUILT_IN_PROFILES.find((entry) => entry.id === best?.profileId);
  const runner = result.all.find((match) => match.profileId !== best?.profileId);
  const expected = harness.profile ? `builtin:${harness.profile}` : null;
  const recognised = best
    ? `${best.profileId} (${best.score.toFixed(2)}${expected && best.profileId !== expected ? `, expected ${expected}` : ''}; next ${runner?.profileId ?? 'none'} ${runner?.score.toFixed(2) ?? ''}), ${read.glyphs.length} glyph rules`
    : `none (best ${result.all[0]?.profileId ?? 'none'} ${result.all[0]?.score.toFixed(2) ?? ''})`;
  if (!best || !profile) return { recognised, score: null, ms: 0 };
  const matched = matchGolden(golden.statblocks, detection.records);
  const reader = new BookReader(lines, detection);
  const choice = templateChoice(matched, harness, reader);
  const derived = reader.derive((variant) => choice.get(variant) ?? null);
  const { mapping } = applyProfile(derived, profile, best, (id) => reader.templatePartsOf(id));
  const results = reader.apply(mapping);
  const ms = Math.round(performance.now() - started);
  const score = emptyScore();
  scoreResults(score, matched.pairs, results, readerFields(reader), mapping);
  return { recognised, score, ms };
}
