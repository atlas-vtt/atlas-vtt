import type { StoreApi } from 'zustand/vanilla';
import type { ExtractionState } from '../extract/extractionState';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { draftReducer, type DraftAction, type DraftMoment } from '../scanJob/book/draftReducer';
import { statblockAt } from '../scanJob/book/ground';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { BookTeacher } from './BookTeacher';
import { NO_TEACHING, type BookTeaching } from './bookTeaching';

/**
 * The way back through what the user did to a Book's statblocks and tokens, one step a time and forward again: every
 * box, part and removal, every value fixed in the sheet or taught, every tick, in the order they were made. A step holds
 * the Draft's statblocks and tokens and the teaching as they stood before it, so going back needs no reading: what the
 * teaching had been read into then is in the Draft again.
 *
 * What the program changes is no step but goes into those that are there: a reading of the teaching a step holds, what a
 * box was read as, and what the user changed in the vault. What comes of a step only later goes into every step that
 * holds it (`late`, `lateTaught`), wherever the user has gone since: taken back, it stays away, and comes with it again. A book set to another game system, or whose notes were matched to earlier ones,
 * begins anew.
 */

/** The Draft and the teaching at one time. */
export interface Moment extends DraftMoment {
  readonly teaching: BookTeaching;
  /** The reading of `teaching` was laid over these statblocks. */
  readonly read: boolean;
}

/** What a step was about, which going back or forward shows: the page it was made on, and the statblock. */
export interface StepPlace {
  readonly page: number;
  readonly statblockId: string | null;
}

export interface Step {
  /** `null` for a step about many statblocks. */
  readonly place: StepPlace | null;
  readonly moment: Moment;
}

export interface BookHistoryDeps {
  readonly store: Pick<StoreApi<ExtractionState>, 'getState'>;
  readonly book: () => Pick<ScanBook, 'edit'>;
  /** `null` for a Book that is not taught. */
  readonly teacher: () => Pick<BookTeacher, 'taught' | 'restore'> | null;
}

/** Steps kept; the oldest go first. */
const KEPT = 100;

const momentOf = (draft: BookDraft): DraftMoment => ({ statblocks: draft.statblocks, tokens: draft.tokens, ...(draft.removed ? { removed: draft.removed } : {}), ...(draft.schema ? { schema: draft.schema } : {}) });
const sameMoment = (a: DraftMoment, b: DraftMoment): boolean => a.statblocks === b.statblocks && a.tokens === b.tokens && a.removed === b.removed && a.schema === b.schema;

/** What the vault and the reading say, which goes into every step it is about. */
const FOLLOWED: ReadonlySet<DraftAction['type']> = new Set(['adopt', 'moved', 'boxRead', 'teach']);
/** Changes after which the steps before hold what no longer fits the Book. */
const ANEW: ReadonlySet<DraftAction['type']> = new Set(['chooseSystem', 'link']);

export class BookHistory {
  private past: Step[] = [];
  private future: Step[] = [];
  /** Changes made while it is not 0 belong to the step under way, or are the program's. */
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

  /**
   * What comes of the user's work after they did it, as an action on the Draft: done to the Draft, which holds that
   * work now, and in every step where `holds` finds it in what is taught.
   */
  late(action: DraftAction, holds: (teaching: BookTeaching) => boolean): void {
    const { draft } = this.deps.store.getState();
    if (!draft) return;
    this.quietly(() => this.deps.book().edit(action));
    this.amend((moment) => (holds(moment.teaching) ? { ...moment, ...changed(draft, moment, action) } : moment));
  }

  /** What the user's work teaches, known only after they did it: `change` gives what is taught at each step, the same where the step has no such work. */
  lateTaught(change: (teaching: BookTeaching, statblocks: DraftMoment['statblocks']) => BookTeaching): void {
    this.amend((moment) => {
      const teaching = change(moment.teaching, moment.statblocks);
      return teaching === moment.teaching ? moment : { ...moment, teaching, read: false };
    });
  }

  /** Every step, back and forward, with its moment as `change` gives it. */
  private amend(change: (moment: Moment) => Moment): void {
    const into = (step: Step): Step => {
      const moment = change(step.moment);
      return moment === step.moment ? step : { ...step, moment };
    };
    this.past = this.past.map(into);
    this.future = this.future.map(into);
  }

  /** The Draft was `before` and is `after` through `action`, the same where the action is only about what was taken back. */
  drafted(before: BookDraft, after: BookDraft, action: DraftAction): void {
    if (action.type === 'restore') return;
    if (before !== after && (ANEW.has(action.type) || (action.type === 'teach' && action.adopt))) {
      this.past = [];
      this.future = [];
    } else if (FOLLOWED.has(action.type)) this.follow(before, action);
    else if (this.joined === 0 && !sameMoment(momentOf(before), momentOf(after))) this.record(placeOf(before, action), before);
  }

  /** The step made last is the one that taught `made`. */
  endsWith(made: FieldFix | BookCorrection): boolean {
    const last = this.past.at(-1);
    const holds = (teaching: BookTeaching | undefined): boolean => [...(teaching?.fixes ?? []), ...(teaching?.corrections ?? [])].includes(made);
    return last !== undefined && holds(this.taught()?.teaching) && !holds(last.moment.teaching);
  }

  undo(): Step | null {
    return this.go(this.past, this.future);
  }

  redo(): Step | null {
    return this.go(this.future, this.past);
  }

  /** What is taught, and whether its reading lies over the Draft; `null` while that is not known. */
  private taught(): Pick<Moment, 'teaching' | 'read'> | null {
    const teacher = this.deps.teacher();
    return teacher ? teacher.taught : { teaching: NO_TEACHING, read: true };
  }

  /** Remembers what stands now, before a change; nothing where it is not known what is taught. */
  private record(place: StepPlace | null, draft: BookDraft | null = this.deps.store.getState().draft): void {
    const taught = this.taught();
    if (!draft || !taught) return;
    this.past = [...this.past, { place, moment: { ...momentOf(draft), ...taught } }].slice(-KEPT);
    this.future = [];
  }

  /** Steps `from` hands back that changed nothing are passed over. */
  private go(from: Step[], to: Step[]): Step | null {
    const { draft } = this.deps.store.getState();
    const taught = this.taught();
    if (!draft || !taught) return null;
    const now: Moment = { ...momentOf(draft), ...taught };
    for (let step = from.pop(); step; step = from.pop()) {
      if (sameMoment(step.moment, now) && step.moment.teaching === now.teaching) continue;
      to.push({ place: step.place, moment: now });
      const { teaching, read, ...moment } = step.moment;
      this.deps.book().edit({ type: 'restore', moment });
      this.deps.teacher()?.restore({ teaching, read });
      return step;
    }
    return null;
  }

  private follow(draft: BookDraft, action: DraftAction): void {
    const teaching = action.type === 'teach' ? this.taught()?.teaching ?? null : null;
    this.amend((moment) => {
      if (action.type === 'teach' && moment.teaching !== teaching) return moment;
      return { ...changed(draft, moment, action), teaching: moment.teaching, read: action.type === 'teach' || moment.read };
    });
  }
}

/** `moment` after `action`, the rest of the Draft as it is now. */
function changed({ removed: _now, ...draft }: BookDraft, { statblocks, tokens, removed, schema }: DraftMoment, action: DraftAction): DraftMoment {
  return momentOf(draftReducer({ ...draft, statblocks, tokens, ...(removed ? { removed } : {}), ...(schema ? { schema } : {}) }, action));
}

/** Where the statblock framed as `about` stands, and which of the Draft's it is. */
export function framePlace(draft: BookDraft | null, about: BoxedStatblock | null): StepPlace | null {
  const page = about?.parts[0]?.page;
  if (!about || page === undefined) return null;
  return { page, statblockId: statblockAt(draft?.statblocks ?? [], about)?.id ?? null };
}

/** The statblock or token an action is about; `null` for one about none or many. */
function placeOf(draft: BookDraft, action: DraftAction): StepPlace | null {
  if (action.type === 'addToken') return { page: action.crop.page, statblockId: null };
  if (!('id' in action)) return null;
  const statblock = draft.statblocks.find((each) => each.id === action.id);
  const token = draft.tokens.find((each) => each.id === action.id);
  return statblock ? { page: statblock.page, statblockId: statblock.id } : token ? { page: token.crop.page, statblockId: null } : null;
}
