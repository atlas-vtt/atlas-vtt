import type { FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { BookLine, StatRecord } from '../../../detect/detectTypes';
import type { RecordReading } from '../../align/readingTypes';
import type { RecordResult } from '../../fill/fillTypes';
import type { Rect } from '../../../geometry/rect';
import type { BookMapping } from '../../model/bookMapping';
import type { RulesReading } from '../../readLayout';
import type { BoxedStatblock } from '../boxes/boxTypes';
import type { Letter } from './lineLetters';

/**
 * Teaching a Book by fixing one value of one statblock, beside boxes and answers: the user shows the
 * words the right value stands in, says the field holds nothing, or types it where the page cannot
 * give it. A book sets its statblocks alike, so a learner may carry a fix to every statblock of the
 * kind. Plain data: it crosses the worker and is kept in the teaching's file.
 */

/**
 * A word a drag took, as the screen established it from the page's exact letter boxes: its text, and where it stands
 * (its page, the line of the page's text layer it is on, its box). The value a drag sets is made of these words alone
 * (`draggedText`); the learner finds the letters of its own lines that stand in the word's box to learn where the book
 * prints the value (`wordsPlace`).
 */
export interface DraggedWord {
  readonly text: string;
  readonly page: number;
  readonly line: number;
  readonly rect: Rect;
}

/**
 * What the user says of one value: where the right value is (the words a drag took, in reading order), that the
 * field holds nothing (what was read there is wrong), the value typed where the page cannot give it (it sets that one
 * value only), or that the value read is right (a learner may keep it as evidence, and no later rule overturns it).
 */
export type FixValue =
  | { readonly kind: 'region'; readonly words: readonly DraggedWord[] }
  | { readonly kind: 'none' }
  | { readonly kind: 'typed'; readonly text: string }
  | { readonly kind: 'right' };

/** One value of one statblock as the user fixed it: the statblock by its frame, the field by its template key. */
export interface FieldFix {
  readonly statblock: BoxedStatblock;
  readonly key: string;
  readonly value: FixValue;
}

/** A fix with the record its statblock was read from; `null` where its frame holds no record. */
export interface PlacedFix {
  readonly fix: FieldFix;
  readonly record: StatRecord | null;
}

/** What a fix learner reads a Book with: its lines, the rules' reading and the mapping the boxes taught. */
export interface FixBook {
  readonly lines: readonly BookLine[];
  /** The letters of a line with the boxes of the glyphs they were read from (`lineLetters`), which a drag's words are found by. */
  readonly letters: (line: BookLine) => readonly Letter[];
  readonly reading: RulesReading;
  readonly mapping: BookMapping;
  /** The template `record` is read into, the Book's for a statblock on no record; `null` where no template reads it. */
  readonly template: (record: StatRecord | null) => string | null;
  /** The field `key` names in that template. */
  readonly field: (record: StatRecord | null, key: string) => TemplateField | undefined;
  /** What `record` says before a mapping turns it into values. */
  readonly recordReading: (record: StatRecord) => RecordReading | null;
  /** How many records of `record`'s kind print `label` (normalised) over a value. */
  readonly labelRecords: (record: StatRecord, label: string) => number;
  /** `record` read with `mapping`'s rules for its kind; `null` where the mapping does not read its kind. */
  readonly read: (mapping: BookMapping, record: StatRecord) => RecordResult | null;
  /** What a value is carried across: the template the record's kind is read into (one layout split into kinds by detection is one); `null` for statblocks on no record. */
  readonly kind: (record: StatRecord | null) => string | null;
  /** What the learner worked out after each of the last fixes it read this Book with; absent where nothing is kept. */
  readonly prefixes?: FixPrefixes;
}

/** A fix (by index) that changed a rule of its kind, and the rules after it. */
export interface RuleStep {
  readonly fix: number;
  readonly mapping: BookMapping;
}

/** What the fixes up to one taught, with the fix (and the record it was placed on) that ends them. */
export interface PrefixState {
  readonly key: string;
  readonly mapping: BookMapping;
  readonly ruled: readonly number[];
  readonly steps: readonly RuleStep[];
  readonly pins: readonly (readonly [number, FieldValue | null])[];
}

/**
 * The learner's state after each fix of the fixes it was last given, kept for one reading, mapping and set of
 * statblocks found: the next step, which gives the same fixes and one more, works out only the new one. Each state
 * is what working the fixes out anew would give.
 */
export interface FixPrefixes {
  states: readonly PrefixState[];
}

/** A statblock found in a step, framed as the user sees it, and the record it was read from. */
export interface FoundFrame {
  readonly frame: BoxedStatblock;
  readonly record: StatRecord | null;
}

/** A value set on one statblock over what the mapping reads there, by the fix (its index) that set it: `null` where the field holds nothing. */
export interface SetValue {
  readonly statblock: BoxedStatblock;
  readonly key: string;
  readonly value: FieldValue | null;
  readonly fix: number;
}

/**
 * What the fixes taught: the mapping every record is read with, values set on single statblocks over
 * it (a value confirmed as read is pinned as it was shown then), and the fixes (by index) that changed
 * a rule of their statblock's kind.
 */
export interface FixLearning {
  readonly mapping: BookMapping;
  readonly values: readonly SetValue[];
  readonly ruled: ReadonlySet<number>;
  /** The rules after each fix that changed them, in the fixes' order: what each carried passes the gate in turn (`ruleCarry`). */
  readonly steps: readonly RuleStep[];
}

/**
 * What became of one fix, as the screen says it: carried to the statblock's kind, set on its own
 * statblock only, or nothing (its statblock is not found, or its template has no such field); and the
 * earlier fixes of the same field whose statblocks the rules now read otherwise than they said.
 */
export interface FixOutcome {
  readonly fix: number;
  readonly reach: 'kind' | 'statblock' | 'none';
  readonly contradicts: readonly number[];
}

/** Fixes in the order given; a later fix of the same field of the same statblock replaces an earlier one. */
export type FixLearner = (book: FixBook, fixes: readonly PlacedFix[]) => FixLearning;
