import type { StatRecord } from '../../detect/detectTypes';
import { recordPlace } from '../../detect/recordPlace';
import { detailDoubt, plainDoubt } from '../../scanJob/doubtKind';
import type { ReadStatblock } from '../../scanJob/scanJobTypes';
import type { RecordResult } from '../fill/fillTypes';
import { matchProfile } from '../profile/profileMatch';
import type { ReadingProfile } from '../../profiles/profileTypes';
import { knownProfile, layoutKinds, type LayoutRead, type TemplateInput } from '../readLayout';
import { bookTemplate, textStatblock } from '../textStatblocks';
import type { BoxAnswer, BoxedStatblock, BoxLearner, BoxLearning, Candidate } from './boxes/boxTypes';
import { withOffers } from './boxes/boxFrame';
import { bestRecord, learnFromBoxes } from './boxes/learnFromBoxes';
import { recordStatblock, sameGround, SAME_GROUND, statblockOverlap } from './boxes/recordParts';
import { grammarFor } from '../threeActions/grammarFor';
import type { grammarStatblock } from '../threeActions/grammarStatblock';
import { withHeldBoxes } from './heldStatblocks';
import type { TeachingBook } from './teachingBook';
import { learnFromFixes } from './fixes/learnFromFixes';
import { applyFixes, fixBook } from './fixes/fixStep';
import { rulesCarried } from './fixes/ruleCarry';
import { nextCheck, type CheckState } from './fixes/nextCheck';
import type { FieldFix, FixLearner, FixOutcome } from './fixes/fixTypes';

/**
 * One step of teaching a Book: what its boxes and answers taught (`learnFromBoxes`), and every
 * statblock found read as `readLayout` reads the Book, through the profile among `profiles` that knows
 * it, else by the rules alone, and where the taught profile knows the Book, the kinds that profile reads as
 * no statblock read with the taught rules (`taughtMapping`). A statblock
 * found on a record (detection's, or one the learner made of a box or a look-alike) is that record's
 * reading, framed by the boxes the learner gives it; one on a record no template reads holds its
 * name, and one on no record (its boxes hold no text) nothing, for the user to fill in. While the boxes taught no kind of statblock (each was drawn
 * where detection saw none), the records the Book was read into before stay beside the candidates,
 * but for those the user said are none and those a candidate stands on the ground of. The fixes go through the fix learner, which takes every statblock shown, those
 * read before included, as one of its kind; what its rules read otherwise than the rules before them is shown only where
 * it passes the gate (`ruleCarry`), and the fixes' own values are set on their own statblocks over what was read. A box the
 * user drew holds what stands in it; only where a record detection found goes on elsewhere is the statblock framed with that
 * too, for its reading holds it. Pure and deterministic.
 */

export interface TextTeaching {
  readonly learning: Omit<BoxLearning, 'profile' | 'records'>;
  /** What became of each fix, in the teaching's order. */
  readonly fixes: readonly FixOutcome[];
  /** The value to ask the user about next, and how many fields of a kind are left unsure. */
  readonly values: CheckState;
  /** One statblock per candidate, in the candidates' order; then, while no kind is taught, the records read before that no candidate is. */
  readonly read: LayoutRead;
}

interface Found {
  readonly candidate: Candidate;
  /** `null` where it stands on none, or is read by its grammar, which takes nothing from detection. */
  readonly record: StatRecord | null;
  readonly result: RecordResult | null;
  readonly grammar: ReturnType<typeof grammarStatblock>;
}

/** The statblock in the candidate's boxes: the first is its box, a second on that page its frame, and the rest go on beyond them. */
function framed(statblock: ReadStatblock, { parts, offers }: Candidate): ReadStatblock {
  const [first, ...rest] = parts;
  if (!first) return statblock;
  const { continuation: _frame, furtherParts: _further, ...own } = statblock;
  const frame = rest[0]?.page === first.page ? rest[0] : null;
  const further = rest.filter((part) => part !== frame).map((part) => ({ page: part.page, rect: part.rect }));
  return { ...own, page: first.page, rect: first.rect, ...(offers ? { offers } : {}), ...(frame ? { continuation: frame.rect } : {}), ...(further.length > 0 ? { furtherParts: further } : {}) };
}

/** A statblock nothing reads: on no record it holds nothing; on a record no template reads, the record's name, unsure, for fixes to go on from. */
function unread(id: string, record: StatRecord | null): ReadStatblock {
  const doubts = [plainDoubt('box-not-read')];
  return { id, page: 0, rect: [0, 0, 0, 0], fields: record?.name ? { name: record.name } : {}, doubts: record?.name ? [...doubts, detailDoubt('field-check', 'name')] : doubts };
}

/** What a step is taught by: boxes, answers and fixes, in the order given. */
export interface StepTeaching {
  readonly boxes: readonly BoxedStatblock[];
  readonly answers: readonly BoxAnswer[];
  readonly fixes?: readonly FieldFix[];
}

/** The learners a step is taught with: the product's own unless a measurement hands in others to compare them with. */
export interface StepLearners {
  readonly boxes?: BoxLearner;
  readonly fixes?: FixLearner;
}

export function teachBook(taught: TeachingBook, teaching: StepTeaching, profiles: readonly ReadingProfile[], templates: readonly TemplateInput[], learners: StepLearners = {}): TextTeaching {
  const { boxes: learner = learnFromBoxes, fixes: fixLearner = learnFromFixes } = learners;
  const book = taught.boxes;
  const known = knownProfile(profiles, book.facts);
  const { profile, records: made = [], ...learning } = taught.boxLearning(learner, teaching.boxes, teaching.answers, layoutKinds(known, book.facts).passes);
  const reading = taught.reading(templates, made);
  const { records } = reading.reader.detection;
  const shapes = records.map((record) => recordStatblock(book.lines, record));
  /** The records read as detection found them. */
  const found = new Set(book.detection.records.flatMap(({ id }) => (made.some((record) => record.id === id) ? [] : [id])));
  const mapping = taught.mapping(reading, known, matchProfile(profile, book.facts).matched ? profile : null, book.facts);
  const recordOf = (statblock: BoxedStatblock): StatRecord | null => records[bestRecord(statblock, shapes) ?? -1] ?? null;
  const byGrammar = grammarFor(templates);
  const fixes = (teaching.fixes ?? []).map((fix) => ({ fix, record: byGrammar(book.lines, fix.statblock) ? null : recordOf(fix.statblock) }));
  const placed = learning.candidates.map((candidate) => {
    const grammar = byGrammar(book.lines, candidate);
    if (grammar) return { candidate, record: null, grammar };
    const whole = withOffers(candidate);
    const record = recordOf(whole);
    return { candidate: record !== null && found.has(record.id) ? whole : candidate, record, grammar: null };
  });
  const refused = teaching.answers.flatMap((answer) => (answer.verdict === 'no' ? [answer.candidate] : []));
  const covered = new Set(placed.flatMap((each) => each.record ?? []));
  const readKinds = new Set(mapping.variants.flatMap((variant) => (variant.skipped || !reading.reader.templatePartsOf(variant.templateId) ? [] : [variant.id])));
  const kept = profile.variants.length > 0 ? [] : records.flatMap((record, at) => {
    const shape = shapes[at];
    if (!shape || !readKinds.has(record.variant) || covered.has(record) || learning.candidates.some((candidate) => sameGround(candidate, shape)) || refused.some((no) => statblockOverlap(no, shape) >= SAME_GROUND)) return [];
    return [{ candidate: { ...shape, certainty: 0 }, record, grammar: null }];
  });
  const listed = [...placed, ...kept];
  const fixing = fixBook(taught, reading, mapping, listed.map(({ candidate, record }) => ({ frame: candidate, record })));
  const fixed = fixes.length > 0 ? fixLearner(fixing, fixes) : { mapping, values: [], ruled: new Set<number>(), steps: [] };
  const carried = fixed.steps.length > 0 ? rulesCarried(fixing, taught.results(reading, mapping), fixes, fixed) : { results: taught.results(reading, fixed.mapping), reached: new Set<number>() };
  const { results } = carried;
  // A fix reaches its kind where the gate let its carry into another statblock, not where it only changed a rule.
  const learnt = { ...fixed, ruled: carried.reached };
  const all: Found[] = listed.flatMap(({ candidate, record, grammar }, at) => {
    const result = (record && results.get(record.id)) ?? null;
    return at >= placed.length && !result ? [] : [{ candidate, record, result, grammar }];
  });
  const template = bookTemplate({ results: all.flatMap((each) => each.result ?? []), templates: reading.templates, others: all.flatMap((each) => each.grammar?.templateId ?? []) });
  const read = all.map(({ candidate, record, result, grammar }, index) => {
    const id = `statblock-${index}`;
    if (grammar) {
      const { templateId, ...own } = grammar;
      return framed({ id, page: 0, rect: [0, 0, 0, 0], ...own, ...(templateId === template ? {} : { templateId }) }, candidate);
    }
    const kind = fixing.kind(record);
    const statblock = framed(record && result ? textStatblock(id, result, recordPlace(book.lines, record), reading.templates[result.variant], template) : unread(id, record), candidate);
    return kind === null ? statblock : { ...statblock, kind };
  });
  const { statblocks, outcomes } = applyFixes(fixing, read, all.map(({ candidate, record }) => ({ frame: candidate, record })), fixes, learnt);
  const values = nextCheck(all.flatMap(({ candidate, record, result }, index) => {
    const shown = statblocks[index];
    return shown ? [{ frame: candidate, record, result, shown }] : [];
  }), fixes, fixing.kind, learnt.ruled);
  return { learning, fixes: outcomes, values, read: { template, statblocks: withHeldBoxes(statblocks, learning.candidates, teaching.boxes) } };
}
