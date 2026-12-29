import type { BookLine, Detection, StatRecord } from '../../../detect/detectTypes';
import type { Rect } from '../../../geometry/rect';
import type { ReadingProfile } from '../../../profiles/profileTypes';
import type { BookFacts } from '../../profile/bookFacts';

/**
 * Teaching a Book no profile knows by boxing whole statblocks. The user draws a statblock as Extract's
 * "Add statblock" does, one box per column or page it is set in (Shift+drag adds a part), and answers
 * the look-alikes the learner is least sure of. Plain data: it crosses the worker.
 */

/** One box on one page, in PDF points, as Extract draws it (`Crop`). */
export interface BoxPart {
  readonly page: number;
  readonly rect: Rect;
}

/** A place outside a drawn box the statblock in it seems to go on at, or to begin at (`before`): offered to the user, and no part of it until they add it. */
export interface OfferedPart extends BoxPart {
  readonly before?: true;
}

/** A statblock as boxes in reading order: more than one where it goes on in the next column or on the next page. */
export interface BoxedStatblock {
  /** The draft's statblock it is the frame of, whatever becomes of that one's frame; absent where nothing drawn or shown stands behind it. */
  readonly id?: string;
  readonly parts: readonly BoxPart[];
  /** The user set its edges: it holds what stands between them and nothing else, where one drawn by hand means the statblock under it. */
  readonly exact?: true;
}

/** A statblock the learner takes for one, and how sure it is (0 to 1; 1 once the user drew or confirmed it). */
export interface Candidate extends BoxedStatblock {
  readonly certainty: number;
  /** The box the user drew it by, as an index into the boxes: taking that box back takes this statblock back. */
  readonly box?: number;
  /** The box is another statblock's, which starts it: this one stands in it beside that one. */
  readonly beside?: true;
  /** Where the reader takes a statblock the user boxed to go on outside that box. */
  readonly offers?: readonly OfferedPart[];
}

/**
 * The user's answer to a suggested candidate: it is a statblock as boxed, it is one but boxed as
 * `to` (parts moved, added or taken away), or it is none.
 */
export type BoxAnswer =
  | { readonly candidate: BoxedStatblock; readonly verdict: 'yes' }
  | { readonly candidate: BoxedStatblock; readonly verdict: 'adjust'; readonly to: BoxedStatblock }
  | { readonly candidate: BoxedStatblock; readonly verdict: 'no' };

/**
 * What the worker holds of an open Book: its lines, what detection found in them, the facts profiles
 * are matched by, the look each detected kind sets its descriptions in, the recurring labels
 * each line holds and the kinds a known layout passes over.
 */
export interface BoxBook {
  readonly lines: readonly BookLine[];
  readonly detection: Detection;
  readonly facts: BookFacts;
  readonly ledes: ReadonlyMap<string, string>;
  readonly labels: readonly (readonly string[])[];
  /** The detected kinds the layout that knows the Book reads as no statblock. */
  readonly passed: ReadonlySet<string>;
}

/**
 * What the boxes and answers taught: a profile of layout facts only (read through `applyProfile` as
 * the shipped ones are), every statblock found, the one to ask about next (`null`: nothing left to
 * ask) and whether more answers would no longer change what was found.
 */
export interface BoxLearning {
  readonly profile: ReadingProfile;
  readonly candidates: readonly Candidate[];
  readonly next: Candidate | null;
  readonly settled: boolean;
  /** Records the learner made of boxes and look-alikes, read beside detection's, each in the place of a record of its name (`withTaughtRecords`); none where it made none. */
  readonly records?: readonly StatRecord[];
}

export type BoxLearner = (book: BoxBook, boxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[]) => BoxLearning;
