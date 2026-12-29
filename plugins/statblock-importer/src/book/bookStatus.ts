import type { BookDraft } from '../scanJob/book/bookDraft';
import type { ExtractionState } from '../extract/extractionState';
import { onlyTokens } from '../scanJob/book/tokenDraft';
import { draftProgress, type BookProgress } from '../store/bookEntry';

/**
 * How far a Book has come, worked out in this one place for everyone who shows it: the library's stage with its counts,
 * and what is left to go on with, as the resume pill names it. Pure.
 */

export type BookStage =
  | BookProgress
  /** Its pages are read in this session; `share` from 0 to 1. */
  | { readonly kind: 'reading'; readonly share: number; readonly found: number };

export interface BookStatus {
  /** `null` for a reading that failed: the book's entry says how far it came. */
  readonly stage: BookStage | null;
  /** What waits for the user; `null` once nothing does: imported, nothing found, or never searched for statblocks. */
  readonly pending: 'reading' | 'review' | null;
}

/** A Book opened to read and never searched for statblocks. */
export const UNREAD: BookStatus = { stage: { kind: 'unread' }, pending: null };

/** What of an extraction's state the status follows. */
export type StatusSource = Pick<ExtractionState, 'step' | 'phase' | 'statblocks' | 'draft'>;

const drafted = new WeakMap<BookDraft, BookStage>();

/** A draft's counts and save state, worked out once per draft. */
function draftStage(draft: BookDraft): BookStage {
  let stage = drafted.get(draft);
  if (!stage) {
    stage = draftProgress(draft);
    drafted.set(draft, stage);
  }
  return stage;
}

function stageOf({ phase, statblocks, draft }: StatusSource): BookStage | null {
  const underWay = phase.kind === 'reading' || phase.kind === 'stopped';
  if (draft && !(underWay && onlyTokens(draft))) return draftStage(draft);
  const found = statblocks.length;
  if (phase.kind === 'idle') return found > 0 ? { kind: 'reading', share: 0, found } : { kind: 'unread' };
  if (phase.kind === 'reading' || phase.kind === 'stopped') return { kind: phase.kind, share: Math.min(1, Math.max(0, (phase.page - 1) / Math.max(1, phase.total))), found };
  return phase.kind === 'read' ? { kind: 'read', found } : null;
}

function pendingOf({ step, phase, statblocks }: StatusSource): BookStatus['pending'] {
  const nothing = statblocks.length === 0 && (phase.kind === 'idle' || phase.kind === 'read');
  if (step === 'saved' || nothing) return null;
  return step === 'reading' && phase.kind !== 'read' ? 'reading' : 'review';
}

const statuses = new WeakMap<StatusSource, BookStatus>();

/** The status of an extraction in `state`; the same object for the same state. */
export function bookStatus(state: StatusSource): BookStatus {
  let status = statuses.get(state);
  if (!status) {
    status = { stage: stageOf(state), pending: pendingOf(state) };
    statuses.set(state, status);
  }
  return status;
}

/** How much of the book was read, 0 to 1, as the resume pill says it. */
export function readingShare(stage: BookStage | null): number {
  if (stage?.kind === 'reading' || stage?.kind === 'stopped') return stage.share;
  return stage?.kind === 'read' || stage?.kind === 'draft' ? 1 : 0;
}

/** The two say the same: a new state that changed nothing shown leaves the status as it was. */
export function sameStatus(a: BookStatus, b: BookStatus): boolean {
  return a === b || (a.pending === b.pending && JSON.stringify(a.stage) === JSON.stringify(b.stage));
}
