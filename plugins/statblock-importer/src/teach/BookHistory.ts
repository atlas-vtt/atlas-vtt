import type { StoreApi } from 'zustand/vanilla';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import type { ExtractionState } from '../extract/extractionState';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../scanJob/book/draftReducer';
import { withWork, workOf, type DraftWork } from '../scanJob/book/ownWork';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { BookTeacher } from './BookTeacher';
import { NO_TEACHING, type BookTeaching } from './bookTeaching';

/**
 * The way back through what the user did to a Book's statblocks and tokens, one step a time and forward again: every
 * box, part and removal, every value typed, every word marked, every tick, in the order they were made. A step holds what
 * they had done before it and what they had taught, never what the reader made of it: going back or forward puts that
 * work in place and reads the Book again for it, and a reading of any other step is thrown away.
 *
 * What the user changes in the vault is no step, but goes into those that are there. A book set to another game system,
 * or whose notes were matched to earlier ones, begins anew.
 */

/** What a step was about, which going back or forward shows: the page it was made on, and the statblock. */
export interface StepPlace {
  readonly page: number;
  readonly statblockId: string | null;
}

export interface Step {
  /** `null` for a step about many statblocks. */
  readonly place: StepPlace | null;
  readonly work: DraftWork;
  readonly teaching: BookTeaching;
  /** The templates of the Book as they were then: the lines its values were typed on. */
  readonly sheets: readonly StatblockTemplate[];
}

export interface BookHistoryDeps {
  readonly store: Pick<StoreApi<ExtractionState>, 'getState'>;
  readonly book: () => Pick<ScanBook, 'edit' | 'readAgain'>;
  /** `null` for a Book that is not taught. */
  readonly teacher: () => Pick<BookTeacher, 'taught' | 'restore'> | null;
  /** The Book is read again through what it is taught; else its boxes were each read by themselves. */
  readonly teaches: () => boolean;
}

/** Steps kept; the oldest go first. */
const KEPT = 100;

/** What the user changed in the vault, an import they took back with it. */
const FOLLOWED: ReadonlySet<DraftAction['type']> = new Set(['adopt', 'moved', 'artGone']);
/** What a reading makes of what the user did. */
const READ: ReadonlySet<DraftAction['type']> = new Set(['teach', 'restore']);
/** Changes after which the steps before hold what no longer fits the Book. */
const ANEW: ReadonlySet<DraftAction['type']> = new Set(['chooseSystem', 'link']);

export class BookHistory {
  private past: Step[] = [];
  private future: Step[] = [];
  /** Changes made while it is not 0 belong to the step under way. */
  private joined = 0;

  constructor(private readonly deps: BookHistoryDeps) {}

  /** What `run` changes is one step, about `place`. */
  step<T>(place: StepPlace | null, run: () => T): T {
    if (this.joined === 0) this.record(place);
    return this.quietly(run);
  }

  /** What `run` changes is no step of its own. */
  quietly<T>(run: () => T): T {
    this.joined++;
    try {
      return run();
    } finally {
      this.joined--;
    }
  }

  /** The Draft was `before` and is `after` through `action`. */
  drafted(before: BookDraft, after: BookDraft, action: DraftAction): void {
    if (before === after) return;
    if (ANEW.has(action.type) || (action.type === 'teach' && action.adopt)) [this.past, this.future] = [[], []];
    else if (FOLLOWED.has(action.type)) this.follow(before, action);
    else if (this.joined === 0 && !READ.has(action.type) && (before.statblocks !== after.statblocks || before.tokens !== after.tokens)) this.record(placeOf(before, action), before);
  }

  /** The step made last is the one that taught `made`. */
  endsWith(made: FieldFix | BookCorrection): boolean {
    const last = this.past.at(-1);
    const holds = ({ fixes = [], corrections = [] }: BookTeaching): boolean => [...fixes, ...corrections].includes(made);
    const taught = this.taught();
    return last !== undefined && taught !== null && holds(taught) && !holds(last.teaching);
  }

  undo(): Step | null {
    return this.go(this.past, this.future);
  }

  redo(): Step | null {
    return this.go(this.future, this.past);
  }

  /** What is taught; `null` while that is not known. */
  private taught(): BookTeaching | null {
    const teacher = this.deps.teacher();
    return teacher ? teacher.taught : NO_TEACHING;
  }

  /** What the user did up to now, for a step about `place`; `null` where it is not known what is taught. */
  private now(place: StepPlace | null, draft: BookDraft | null = this.deps.store.getState().draft): Step | null {
    const teaching = this.taught();
    return draft && teaching && { place, work: workOf(draft, place?.statblockId), teaching, sheets: draft.schema?.templates ?? [] };
  }

  /** Remembers what the user did up to now, before a change. */
  private record(place: StepPlace | null, draft?: BookDraft): void {
    const now = this.now(place, draft);
    if (!now) return;
    this.past = [...this.past, now].slice(-KEPT);
    this.future = [];
  }

  /** Steps `from` hands back that changed nothing are passed over. */
  private go(from: Step[], to: Step[]): Step | null {
    for (let step = from.pop(); step; step = from.pop()) {
      const now = this.now(step.place);
      if (!now) return null;
      // Only a reading brings back what was read of a statblock that is gone, or fits a frame that was just drawn.
      const there = new Set(this.deps.store.getState().draft?.statblocks.map(({ id }) => id));
      const again = step.teaching !== now.teaching || step.work.statblocks.some(({ id, drawn }) => drawn || !there.has(id));
      if (!again && JSON.stringify(step.work) === JSON.stringify(now.work)) continue;
      to.push(now);
      this.deps.book().edit({ type: 'restore', work: step.work, again, sheets: step.sheets });
      if (!this.deps.teaches()) this.deps.book().readAgain();
      if (again) this.deps.teacher()?.restore(step.teaching);
      return step;
    }
    return null;
  }

  private follow(draft: BookDraft, action: DraftAction): void {
    const into = (step: Step): Step => ({ ...step, work: workOf(draftReducer(withWork(draft, step.work, false), action), step.place?.statblockId) });
    this.past = this.past.map(into);
    this.future = this.future.map(into);
  }
}

/** Where the statblock framed as `about` stands, and which it is. */
export function framePlace(about: BoxedStatblock | null): StepPlace | null {
  const page = about?.parts[0]?.page;
  return page === undefined ? null : { page, statblockId: about?.id ?? null };
}

/** The statblock or token an action is about; `null` for one about none or many. */
function placeOf(draft: BookDraft, action: DraftAction): StepPlace | null {
  if (action.type === 'addToken') return { page: action.crop.page, statblockId: null };
  if (!('id' in action)) return null;
  const statblock = draft.statblocks.find((each) => each.id === action.id);
  const token = draft.tokens.find((each) => each.id === action.id);
  return statblock ? { page: statblock.page, statblockId: statblock.id } : token ? { page: token.crop.page, statblockId: null } : null;
}
