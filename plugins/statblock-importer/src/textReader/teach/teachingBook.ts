import type { BookLine, StatRecord } from '../../detect/detectTypes';
import type { PageGlyphs } from '../../pipeline/pageGlyphs';
import type { ReadingProfile } from '../../profiles/profileTypes';
import type { RecordResult } from '../fill/fillTypes';
import type { BookMapping, VariantMapping } from '../model/bookMapping';
import { factsFromDetection, type BookFacts } from '../profile/bookFacts';
import { RecordReadings } from '../align/recordReadings';
import { rulesReading, taughtMapping, type RulesReading, type TemplateInput } from '../readLayout';
import type { LaidOutBook } from '../readTextBook';
import type { BoxAnswer, BoxBook, BoxedStatblock, BoxLearner, BoxLearning } from './boxes/boxTypes';
import { boxBookOf } from './boxes/learnFromBoxes';
import { withTaughtRecords } from './boxes/boxedRecords';
import type { FixPrefixes } from './fixes/fixTypes';
import { printsThreeActions } from '../threeActions/readThreeActions';
import { lineLetters, type Letter } from './fixes/lineLetters';

/** Kinds read with fixed rules kept at once: a step reads each fix's kind as it stood before that fix. */
const KEPT_KINDS = 32;
/** Whole readings kept at once: a fix step reads every record with the rules before the fixes and after them. */
const KEPT_READINGS = 2;
/** Pages whose glyphs are kept at once, while the letters of lines near drag fixes are read from them. */
const KEPT_GLYPH_PAGES = 8;

/**
 * A Book laid out by its text as the worker keeps it while it is taught: what a step of teaching
 * needs that the boxes and answers do not change is worked out once (the facts profiles are matched
 * by, what the learner reads of the Book, the rules' reading for the templates), shared with the
 * reading, what the boxes and answers teach is kept for the last ones, and the records' reading is
 * kept for the last mapping read, which most answers leave as it was. Every reading shares one memo of the records read, so a step reads again only the records
 * its taught records change. Every value is what working it out anew would give.
 */
export class TeachingBook {
  private known: BookFacts | null = null;
  private grammar: boolean | null = null;
  private learnt: BoxBook | null = null;
  private learning: { readonly learner: BoxLearner; readonly key: string; readonly learnt: BoxLearning } | null = null;
  private rules: { readonly key: string; readonly reading: RulesReading } | null = null;
  private mapped: { readonly key: string; readonly reading: RulesReading; readonly mapping: BookMapping } | null = null;
  private read: readonly { readonly key: string; readonly mapping: BookMapping; readonly reading: RulesReading; readonly results: ReadonlyMap<string, RecordResult> }[] = [];
  private readonly memo: RecordReadings;
  private kinds: { readonly reading: RulesReading; readonly results: Map<string, readonly RecordResult[]> } | null = null;
  private prefixes: { readonly reading: RulesReading; readonly mapping: BookMapping; readonly found: string; readonly kept: FixPrefixes } | null = null;
  private readonly pageGlyphs = new Map<number, PageGlyphs | null>();
  private readonly letterLines = new WeakMap<BookLine, readonly Letter[]>();

  constructor(readonly laidOut: LaidOutBook) {
    this.memo = new RecordReadings(laidOut.lines);
  }

  get facts(): BookFacts {
    this.known ??= factsFromDetection(this.laidOut.lines, this.laidOut.detection);
    return this.known;
  }

  /** It prints statblocks of a grammar the reader knows, whatever its layout. */
  get hasGrammar(): boolean {
    this.grammar ??= printsThreeActions(this.laidOut.lines);
    return this.grammar;
  }

  get boxes(): BoxBook {
    this.learnt ??= boxBookOf(this.laidOut.lines, this.laidOut.detection, this.facts);
    return this.learnt;
  }

  /**
   * What `learner` learns from the boxes and answers, with `passed` the kinds a known layout reads as no statblock; kept for
   * the last ones, which a step that only fixes values leaves as they were.
   */
  boxLearning(learner: BoxLearner, boxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[], passed: ReadonlySet<string>): BoxLearning {
    const key = JSON.stringify([boxes, answers, [...passed]]);
    if (this.learning?.learner !== learner || this.learning.key !== key) this.learning = { learner, key, learnt: learner({ ...this.boxes, passed }, boxes, answers) };
    return this.learning.learnt;
  }

  /** The records read by the rules alone, with the records `taught` beside detection's, each kind in the template that reads most of it. */
  reading(templates: readonly TemplateInput[], taught: readonly StatRecord[] = []): RulesReading {
    const key = JSON.stringify([templates, taught.map((record) => [record.key, record.nameLines, record.lines])]);
    if (this.rules?.key !== key) this.rules = { key, reading: rulesReading(this.laidOut.lines, templates, withTaughtRecords(this.laidOut.lines, this.laidOut.detection, taught), this.memo) };
    return this.rules.reading;
  }

  /** The mapping `reading` derives with the rules of the profile `known` and those of `taught` (`taughtMapping`). */
  mapping(reading: RulesReading, known: ReadingProfile | null, taught: ReadingProfile | null, facts: BookFacts): BookMapping {
    const key = JSON.stringify([known, taught]);
    if (this.mapped?.reading !== reading || this.mapped.key !== key) this.mapped = { key, reading, mapping: taughtMapping(reading, known, taught, facts) };
    return this.mapped.mapping;
  }

  /** The records of one kind of `reading` read with `variant`'s rules; the last few kinds read are kept, as fixes read a kind again and again. */
  kindResults(reading: RulesReading, variant: VariantMapping): readonly RecordResult[] {
    if (this.kinds?.reading !== reading) this.kinds = { reading, results: new Map() };
    const key = JSON.stringify(variant);
    const known = this.kinds.results.get(key);
    if (known) return known;
    const results = reading.reader.apply({ variants: [variant] });
    if (this.kinds.results.size >= KEPT_KINDS) this.kinds.results.delete(this.kinds.results.keys().next().value ?? '');
    this.kinds.results.set(key, results);
    return results;
  }

  /** What the fix learner keeps of its last fixes for `reading`, `mapping` and the statblocks `found` (`FixPrefixes`); anew where one of them changed. */
  fixPrefixes(reading: RulesReading, mapping: BookMapping, found: readonly { readonly frame: BoxedStatblock; readonly record: StatRecord | null }[]): FixPrefixes {
    const key = JSON.stringify(found.map((each) => [each.frame, each.record?.id ?? null]));
    if (this.prefixes?.reading !== reading || this.prefixes.mapping !== mapping || this.prefixes.found !== key) this.prefixes = { reading, mapping, found: key, kept: { states: [] } };
    return this.prefixes.kept;
  }

  /** The letters of `line` (`lineLetters`), kept for every line asked for: a step places every drag fix anew, on few lines. */
  letters(line: BookLine): readonly Letter[] {
    const known = this.letterLines.get(line);
    if (known) return known;
    const letters = lineLetters(line, this.glyphs(line.page) ?? { page: line.page, spans: [] });
    this.letterLines.set(line, letters);
    return letters;
  }

  /** Where the letters of `page` stand (`LaidOutBook.glyphs`); the last pages asked for are kept. */
  glyphs(page: number): PageGlyphs | null {
    const kept = this.pageGlyphs.get(page);
    if (kept !== undefined) {
      this.pageGlyphs.delete(page);
      this.pageGlyphs.set(page, kept);
      return kept;
    }
    const read = this.laidOut.glyphs(page);
    this.pageGlyphs.set(page, read);
    if (this.pageGlyphs.size > KEPT_GLYPH_PAGES) this.pageGlyphs.delete(this.pageGlyphs.keys().next().value ?? page);
    return read;
  }

  /** Every record of `reading` read with `mapping`, by record id; the last two kept, as a fix step reads with the rules before the fixes and after them. */
  results(reading: RulesReading, mapping: BookMapping): ReadonlyMap<string, RecordResult> {
    const same = this.read.find((each) => each.reading === reading && each.mapping === mapping);
    if (same) return same.results;
    const key = JSON.stringify(mapping);
    const known = this.read.find((each) => each.reading === reading && each.key === key);
    const read = known ? { ...known, mapping } : { key, mapping, reading, results: new Map(reading.reader.apply(mapping).map((result) => [result.record, result])) };
    this.read = [read, ...this.read.filter((each) => each !== known)].slice(0, KEPT_READINGS);
    return read.results;
  }
}
