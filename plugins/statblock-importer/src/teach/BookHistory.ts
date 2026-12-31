import type { StoreApi } from 'zustand/vanilla';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import type { ExtractionState } from '../extract/extractionState';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../scanJob/book/draftReducer';
import { askedNoMore, type FinishedItems } from '../scanJob/book/importList';
import { changedWork, workNoMore, workOf, type DraftWork } from '../scanJob/book/ownWork';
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
 * A reading that fails changes nothing (`putBack`): what asked for it is as it was before, and what the user did meanwhile
 * that asked for none stays.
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

/** All there is of a Book at one time. */
interface Standing {
  readonly draft: BookDraft;
  readonly teaching: BookTeaching;
  readonly past: readonly Step[];
  readonly future: readonly Step[];
}

/** What was done to a Book in one go: changes of the Draft, in a step about `place` where there is one, or a step back or forward. */
type Deed = { readonly step?: { readonly place: StepPlace | null }; readonly actions: readonly DraftAction[] } | 'undo' | 'redo';

/** Readings asked for and not laid yet: what stood before the first of them, and what was done since that asked for none. */
interface Asked {
  readonly before: Standing;
  readonly since: Deed[];
}

/** Steps kept; the oldest go first. */
const KEPT = 100;

/** What is no step of its own but belongs in those there are: what the user changed in the vault, an import they took back with it, and the name read for a token they drew. */
const FOLLOWED: ReadonlySet<DraftAction['type']> = new Set(['adopt', 'moved', 'artGone', 'nameToken']);
/** What a reading makes of what the user did. */
const READ: ReadonlySet<DraftAction['type']> = new Set(['teach', 'restore', 'putBack']);
/** Changes after which the steps before hold what no longer fits the Book. */
const ANEW: ReadonlySet<DraftAction['type']> = new Set(['chooseSystem', 'link']);

export class BookHistory {
  private past: Step[] = [];
  private future: Step[] = [];
  /** Changes made while it is not 0 belong to the step under way. */
  private joined = 0;
  /** The step under way: what stood before it, what it changed so far, and whether it asked for a reading. */
  private open: { readonly before: Standing | null; readonly actions: DraftAction[]; asks: boolean } | null = null;
  private asked: Asked | null = null;

  constructor(private readonly deps: BookHistoryDeps) {}

  /** What `run` changes is one step, about `place`. */
  step<T>(place: StepPlace | null, run: () => T): T {
    if (this.joined > 0) return this.quietly(run);
    return this.together(({ actions }) => ({ step: { place }, actions }), () => {
      this.record(place);
      return this.quietly(run);
    });
  }

  /** The Book is to be read for what is taught now. */
  asks(): void {
    if (this.open) this.open.asks = true;
    const before = this.open ? this.open.before : this.standing();
    if (before) this.asked ??= { before, since: [] };
  }

  /** The reading of what is taught now is laid over the Draft. */
  laid(): void {
    this.asked = null;
  }

  /** The reading asked for failed: the Book is as it was before, `teach` hearing what was taught then, but for what was done since that asked for none. */
  putBack(teach: (teaching: BookTeaching) => void): void {
    const { asked } = this;
    if (!asked) return;
    this.asked = null;
    this.deps.book().edit({ type: 'putBack', draft: asked.before.draft });
    teach(asked.before.teaching);
    [this.past, this.future] = [[...asked.before.past], [...asked.before.future]];
    for (const deed of asked.since) {
      if (typeof deed === 'string') this[deed]();
      else if (deed.step) this.step(deed.step.place, () => deed.actions.forEach((action) => this.deps.book().edit(action)));
      else deed.actions.forEach((action) => this.deps.book().edit(action));
    }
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
    if (this.open) this.open.actions.push(action);
    else if (!READ.has(action.type)) this.asked?.since.push({ actions: [action] });
    if (ANEW.has(action.type) || (action.type === 'teach' && action.adopt === true)) [this.past, this.future] = [[], []];
    else if (action.type === 'imported') this.settle(action.finished);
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
    return this.together(() => 'undo', () => this.go(this.past, this.future));
  }

  redo(): Step | null {
    return this.together(() => 'redo', () => this.go(this.future, this.past));
  }

  /** What `run` does is one deed, which `deed` tells of it: where a reading is waited for, it is done again should that fail, unless it asks for one itself. */
  private together<T>(deed: (open: { readonly actions: readonly DraftAction[] }) => Deed, run: () => T): T {
    const open = { before: this.standing(), actions: [] as DraftAction[], asks: false };
    this.open = open;
    try {
      return run();
    } finally {
      this.open = null;
      if (!open.asks) this.asked?.since.push(deed(open));
    }
  }

  private standing(): Standing | null {
    const [{ draft }, teaching] = [this.deps.store.getState(), this.taught()];
    return draft && teaching && { draft, teaching, past: [...this.past], future: [...this.future] };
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
      const again = step.teaching !== now.teaching || step.work.statblocks.some(({ id, drawn, anew }) => drawn || anew || !there.has(id));
      if (!again && JSON.stringify(step.work) === JSON.stringify(now.work)) continue;
      to.push(now);
      this.deps.book().edit({ type: 'restore', work: step.work, again, sheets: step.sheets });
      if (!this.deps.teaches()) this.deps.book().readAgain();
      if (again) this.deps.teacher()?.restore(step.teaching);
      // A value taken back while a box waits to be read is so without that box as well.
      if (this.open && step.teaching === now.teaching) this.open.asks = false;
      return step;
    }
    return null;
  }

  /** What an import finished is asked for again by no step before it either: going back to one asks for nothing. */
  private settle({ statblocks, tokens }: FinishedItems): void {
    const into = (step: Step): Step => ({ ...step, work: { ...step.work, statblocks: workNoMore(step.work.statblocks, statblocks), tokens: askedNoMore(step.work.tokens, tokens) } });
    this.past = this.past.map(into);
    this.future = this.future.map(into);
  }

  private follow(draft: BookDraft, action: DraftAction): void {
    const into = (step: Step): Step => ({ ...step, work: changedWork(draft, step.work, (then) => draftReducer(then, action), step.place?.statblockId) });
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
