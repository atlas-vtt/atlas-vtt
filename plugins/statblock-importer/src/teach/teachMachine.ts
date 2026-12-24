import type { Candidate } from '../textReader/teach/boxes/boxTypes';
import type { FixOutcome } from '../textReader/teach/fixes/fixTypes';
import type { CheckState, ValueCheck } from '../textReader/teach/fixes/nextCheck';

/**
 * Where teaching a Book stands, changed by one reducer: nothing taught yet this time (`idle`), the
 * Book being read again after a box, an answer or a fix (`reading`), a question put to the user
 * (`asking`), nothing left to ask (`settled`), or the reading again failed (`failed`). Each reading
 * again is a numbered step: a change made while one runs starts the next, and what an earlier step
 * read or how it failed is no longer heard. `found` is how many statblocks the last step found,
 * `toCheck` how many fields of a kind it left unsure, `unsure` every value it left unsure, and `fixes`
 * what became of each fix. A reading through nothing taught, before any step, tells what it left unsure and
 * the question it would put, which stands as the question teaching asks (`surveyed`). Pure.
 */

/**
 * One question, of two kinds: is this look-alike a statblock, asked while the boxes have not settled
 * what one is; then is this value right, about the field of a kind the reading is least sure of.
 */
export type Question =
  | { readonly kind: 'statblock'; readonly candidate: Candidate }
  | ({ readonly kind: 'value' } & ValueCheck);

export type TeachPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'asking'; readonly question: Question }
  | { readonly kind: 'settled' }
  | { readonly kind: 'failed'; readonly message: string };

export interface TeachState {
  readonly phase: TeachPhase;
  /** The step under way or last ended; 0 before the first. */
  readonly step: number;
  /** Statblocks the last step that ended found; `null` before one did. */
  readonly found: number | null;
  /** Fields of a kind the last step or quiet reading that ended left unsure; `null` before one did. */
  readonly toCheck: number | null;
  /** Every value the last step that ended left unsure, in the order it would ask about them (`CheckState.unsure`); none before one did. */
  readonly unsure?: readonly ValueCheck[];
  /** What became of each fix in the last step that ended, in the teaching's order. */
  readonly fixes: readonly FixOutcome[];
}

/** What a reading of the Book would ask: the look-alike it is least sure of and whether the boxes settled what a statblock is, and the values left unsure. */
interface WouldAsk {
  readonly next: Candidate | null;
  readonly settled: boolean;
  readonly values?: CheckState;
}

export type TeachEvent =
  /** A box, a part, an answer or a fix changed what was taught, or teaching goes on where it was left: the Book is read again. */
  | { readonly type: 'asked' }
  /** Step `step` read the Book again: how many statblocks it found, what it would ask, and what became of each fix. */
  | ({ readonly type: 'read'; readonly step: number; readonly found: number; readonly fixes?: readonly FixOutcome[] } & WouldAsk)
  | { readonly type: 'failed'; readonly step: number; readonly message: string }
  /** The Book was read through nothing taught, quietly, before any step: what it would ask. */
  | ({ readonly type: 'surveyed' } & WouldAsk);

export const IDLE_TEACHING: TeachState = { phase: { kind: 'idle' }, step: 0, found: null, toCheck: null, unsure: [], fixes: [] };

/** Statblock questions first while the boxes are unsettled, then the value the reading is least sure of. */
function questionOf(event: WouldAsk): Question | null {
  if (!event.settled && event.next) return { kind: 'statblock', candidate: event.next };
  const check = event.values?.check;
  return check ? { kind: 'value', ...check } : null;
}

export function teachReducer(state: TeachState, event: TeachEvent): TeachState {
  switch (event.type) {
    case 'asked':
      return { ...state, phase: { kind: 'reading' }, step: state.step + 1 };
    case 'read': {
      if (event.step !== state.step || state.phase.kind !== 'reading') return state;
      const question = questionOf(event);
      const phase: TeachPhase = question ? { kind: 'asking', question } : { kind: 'settled' };
      return { ...state, phase, found: event.found, toCheck: event.values?.toCheck ?? null, unsure: event.values?.unsure ?? [], fixes: event.fixes ?? [] };
    }
    case 'failed':
      return event.step !== state.step || state.phase.kind !== 'reading' ? state : { ...state, phase: { kind: 'failed', message: event.message } };
    case 'surveyed': {
      if (state.step > 0) return state;
      const question = questionOf(event);
      return { ...state, phase: question ? { kind: 'asking', question } : { kind: 'idle' }, toCheck: event.values?.toCheck ?? 0, unsure: event.values?.unsure ?? [] };
    }
  }
}

/** The look-alike asked about, where the question is about one. */
export function askedCandidate(state: TeachState): Candidate | null {
  return state.phase.kind === 'asking' && state.phase.question.kind === 'statblock' ? state.phase.question.candidate : null;
}

/** The value asked about, where the question is about one. */
export function askedValue(state: TeachState): ValueCheck | null {
  if (state.phase.kind !== 'asking' || state.phase.question.kind !== 'value') return null;
  const { kind: _question, ...check } = state.phase.question;
  return check;
}
