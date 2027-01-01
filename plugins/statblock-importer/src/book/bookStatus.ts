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
  | { readonly kind: 'reading'; readonly share: number };

export interface BookStatus {
  /** `null` for a reading that failed: the book's entry says how far it came. */
  readonly stage: BookStage | null;
  /** What waits for the user; `null` once nothing does: imported, or no statblock drawn in it. */
  readonly pending: 'reading' | 'review' | null;
}

/** A Book opened to read and never searched for statblocks. */
export const UNREAD: BookStatus = { stage: { kind: 'unread' }, pending: null };

/** What of an extraction's state the status follows. */
export type StatusSource = Pick<ExtractionState, 'step' | 'phase' | 'draft'>;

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

function stageOf({ phase, draft }: StatusSource): BookStage | null {
  if (draft && !((phase.kind === 'reading' || phase.kind === 'stopped') && onlyTokens(draft))) return draftStage(draft);
  switch (phase.kind) {
    case 'idle': return { kind: 'unread' };
    case 'reading': return { kind: 'reading', share: shareOf(phase) };
    case 'stopped': return { kind: 'stopped', share: shareOf(phase) };
    case 'read': return { kind: 'read' };
    case 'failed': return null;
  }
}

const shareOf = ({ page, total }: { readonly page: number; readonly total: number }): number => Math.min(1, Math.max(0, (page - 1) / Math.max(1, total)));

function pendingOf({ step, phase, draft }: StatusSource): BookStatus['pending'] {
  if (step === 'saved' || phase.kind === 'idle') return null;
  if (phase.kind !== 'read') return 'reading';
  return draft && draft.statblocks.length > 0 ? 'review' : null;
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
