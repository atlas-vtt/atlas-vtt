import type { StoreApi } from 'zustand/vanilla';
import type { ExtractionState } from '../extract/extractionState';
import type { DraftStatblock } from '../scanJob/book/bookDraft';
import type { DraftAction } from '../scanJob/book/draftReducer';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../worker/protocol';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import { framedBy } from '../scanJob/book/ground';
import { heldOf } from '../scanJob/book/ownWork';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import { messageOf } from '../scanJob/book/bookSave';
import { NO_TEACHING, nothingTaught, pinsOf, toldOf, withAnswer, withCorrection, withFix, withFixes, withFrame, withIds, withoutCorrection, withoutFixes, withoutFrame, type BookTeaching, type TeachingStep } from './bookTeaching';
import { TeachingFile, type TeachingFiles } from './TeachingFile';
import { framePlace, type BookHistory } from './BookHistory';
import { resultOf, taughtIn } from './taughtView';
import { askedCandidate, teachReducer, type TeachEvent } from './teachMachine';

/**
 * Teaching a Book with text by boxing its statblocks and pointing at their values, or saying what words of its page are,
 * for its Extraction: the one owner of the Book's teaching record, which it reads from the Book's file and writes back a
 * moment after each change. Every box, answer and fix reads the Book again in the worker (one step at a time; changes
 * made meanwhile are read in one more step), lays the statblocks found over the Draft, the values the user confirmed
 * kept, and says where teaching stands (`teachMachine`) and what the last fix did (`resultOf`). Only the reading of what
 * is taught now is laid; one the user came back to is known already. One that fails takes what asked for it back. Each change is one step back (`BookHistory`).
 */

export interface BookTeacherDeps {
  readonly store: StoreApi<ExtractionState>;
  readonly edit: (action: DraftAction) => void;
  readonly history: Pick<BookHistory, 'step' | 'quietly' | 'asks' | 'laid' | 'putBack'>;
  readonly sha256: string;
  readonly files: TeachingFiles;
  /** Tells the user something in a notice. */
  readonly notify: (message: string) => void;
  /** One step: the Book read again through `teaching`. */
  readonly teach: (step: TeachingStep, signal: AbortSignal) => Promise<TeachReply>;
  readonly autosaveMs?: number;
}

/** A reading of the Book, and what it was read through: other work of the user's makes another reading of the same teaching. */
interface KnownReply {
  readonly step: TeachingStep;
  readonly reply: TeachReply;
}

/** Readings kept for the steps the user goes back and forth between; each is as large as the Book. */
const REPLIES = 4;

const sameStep = (a: TeachingStep, b: TeachingStep): boolean => a.boxes === b.boxes && a.answers === b.answers && a.fixes === b.fixes && a.corrections === b.corrections && JSON.stringify([a.held, a.through]) === JSON.stringify([b.held, b.through]);

export class BookTeacher {
  private teaching: BookTeaching = NO_TEACHING;
  private readonly loaded: Promise<void>;
  private ready = false;
  /** The last readings, the one laid last first. */
  private replies: readonly KnownReply[] = [];
  private readonly file: TeachingFile;
  private readonly stop = new AbortController();
  private running = false;
  private again = false;
  /** The next reading laid over the Draft brings its templates, as the Book was set to a game system: hears whether it was laid or failed. */
  private adopting: ((laid: boolean) => void) | null = null;
  /** The fix or correction whose result the next step that reads it tells, and its statblock as it was when it was made. */
  private reporting: { readonly fix: FieldFix | BookCorrection; readonly on: DraftStatblock | undefined } | null = null;
  /** The quiet reading under way only counts what teaching would ask (`resume`) and lays nothing over the Draft, until one must (`readAgain`). */
  private counting = false;

  constructor(private readonly deps: BookTeacherDeps) {
    this.file = new TeachingFile(deps.files, deps.sha256, deps.notify, deps.autosaveMs);
    this.loaded = this.file.read().then((read) => {
      const { draft } = deps.store.getState();
      this.teaching = draft ? withIds(read, draft) : read;
      this.ready = true;
      deps.store.setState((state) => ({ teach: { ...state.teach, ...taughtIn(this.teaching) } }));
    });
  }

  /** A step is under way. */
  get busy(): boolean {
    return this.running;
  }

  /** What is taught; `null` until the Book's file is read. */
  get taught(): BookTeaching | null {
    return this.ready ? this.teaching : null;
  }

  /** The user framed a statblock as `to`, which stood as `was`; `null` for one boxed for the first time. */
  frame(was: BoxedStatblock | null, to: BoxedStatblock): Promise<void> {
    return this.change(to, () => withFrame(this.teaching, was, to));
  }

  /** The user removed the statblock that stood as `was`; one the last reading was told to keep in its frame leaves its ground to others. */
  unframe(was: BoxedStatblock): Promise<void> {
    return this.change(was, () => {
      const left = withoutFrame(this.teaching, was);
      return left === this.teaching && this.replies[0]?.step.held?.some(({ id }) => id === was.id) ? { ...left } : left;
    });
  }

  /** The candidate asked about is a statblock as framed, or none, which the Draft then holds no more. */
  answer(verdict: 'yes' | 'no'): Promise<void> {
    const candidate = askedCandidate(this.deps.store.getState().teach.state);
    if (!candidate) return Promise.resolve();
    const id = framedBy(this.deps.store.getState().draft?.statblocks ?? [], candidate)?.id;
    const asked: BoxedStatblock = { ...(id === undefined ? {} : { id }), parts: candidate.parts };
    return this.change(asked, () => {
      if (verdict === 'no' && id !== undefined) this.deps.edit({ type: 'removeStatblock', id });
      return withAnswer(this.teaching, { candidate: asked, verdict });
    });
  }

  /** What was taught at another time is taught again, and the Book read for it. */
  restore(teaching: BookTeaching): void {
    this.reporting = null;
    this.keepTaught(teaching);
  }

  /** One value of one statblock pointed at or confirmed; the next step tells what a fix did, and nothing of a confirmation. */
  fix(fix: FieldFix): Promise<void> {
    return this.change(fix.statblock, () => withFix(this.teaching, fix), toldOf([fix]));
  }

  /** Several values fixed or confirmed at once (a statblock confirmed whole); its result is told as one fix's would be. */
  fixAll(fixes: readonly FieldFix[]): Promise<void> {
    return this.change(fixes[0]?.statblock ?? null, () => withFixes(this.teaching, fixes), toldOf(fixes));
  }

  /** The fixes `drop` names taken back; the result of the last fix goes with them. */
  unfix(drop: (fix: FieldFix) => boolean): Promise<void> {
    return this.change(null, () => withoutFixes(this.teaching, drop));
  }

  /** What the user said of words on the page of a Book read by its own print; the next step tells which statblocks it changed. */
  correct(correction: BookCorrection): Promise<void> {
    return this.change(correction.statblock, () => withCorrection(this.teaching, correction), correction);
  }

  /** `correction` taken back; the result of the last one goes with it. */
  uncorrect(correction: BookCorrection): Promise<void> {
    return this.change(null, () => withoutCorrection(this.teaching, correction));
  }

  /** Statblock `id` is read as the Book reads it by now, in one step back. */
  readAnew(id: string): void {
    const statblock = this.deps.store.getState().draft?.statblocks.find((each) => each.id === id);
    if (!statblock || !this.ready || this.stop.signal.aborted) return;
    this.deps.history.step({ page: statblock.page, statblockId: id }, () => {
      this.deps.edit({ type: 'readAnew', id });
      this.keepTaught(this.teaching);
    });
  }

  /** The changed statblocks of the last fix's result the user has now looked at lose their mark. */
  seen(id: string): void {
    this.deps.store.setState((state) => {
      const { result } = state.teach;
      if (!result?.unseen.includes(id)) return state;
      return { teach: { ...state.teach, result: { ...result, unseen: result.unseen.filter((each) => each !== id) } } };
    });
  }

  /**
   * Reads the Book again through what was taught, where nothing was this time: teaching goes on where it was left. With
   * nothing taught, once and quietly, only to know what teaching would ask (`surveyed`): the count holds it from the start,
   * and the Draft is left as it is until the first step lays its reading over it.
   */
  async resume(): Promise<void> {
    await this.loaded;
    const { step, toCheck } = this.deps.store.getState().teach.state;
    if (this.stop.signal.aborted || step > 0 || toCheck !== null || this.running) return;
    if (!this.quiet) return this.ask();
    this.counting = true;
    void this.run(true);
  }

  /**
   * Reads the Book again through what was taught, after what it is read into changed. With nothing taught it is read
   * quietly, as it was first read, and laid over the Draft. `adopted`: the Book was set to a game system, whose templates
   * the reading brings into the Draft; it hears whether that reading was laid, or failed. A later system takes its place.
   */
  async readAgain(adopted?: (laid: boolean) => void): Promise<void> {
    await this.loaded;
    if (this.stop.signal.aborted) return;
    if (adopted) {
      this.settle(false);
      this.adopting = adopted;
    }
    this.counting = false;
    this.replies = [];
    if (!this.quiet) this.ask();
    else if (this.running) this.again = true;
    else void this.run(true);
  }

  flush(): Promise<void> {
    return this.loaded.then(() => this.file.flush());
  }

  /** The Book is forgotten: no step goes on and the record's files go. */
  async forget(): Promise<void> {
    this.stop.abort();
    await this.file.remove();
  }

  /** Resolves once the teaching it holds is written. */
  dispose(): Promise<void> {
    this.stop.abort();
    return this.flush();
  }

  /** A reading is quiet only while nothing at all is taught and no step was asked. */
  private get quiet(): boolean {
    return nothingTaught(this.teaching) && this.deps.store.getState().teach.state.step === 0;
  }

  /**
   * One change to what is taught, `make`'s, about the statblock `about`: a step the user can go back, made at once
   * where the Book's file is read, else once it is. `reported`: the fix whose result the step tells, `null` for none; the
   * result told before goes with any change, so its Undo is never the next thing done's.
   */
  private change(about: BoxedStatblock | null, make: () => BookTeaching, reported: FieldFix | BookCorrection | null = null): Promise<void> {
    const now = (): void => {
      if (this.stop.signal.aborted) return;
      const { draft } = this.deps.store.getState();
      this.deps.history.step(framePlace(about), () => {
        const teaching = make();
        this.reporting = reported && { fix: reported, on: draft?.statblocks.find((statblock) => statblock.id === about?.id) };
        if (teaching === this.teaching) this.deps.store.setState((state) => ({ teach: { ...state.teach, result: null } }));
        else this.keepTaught(teaching);
      });
    };
    // Not a step: what stood before it is not known.
    if (!this.ready) return this.loaded.then(() => this.deps.history.quietly(now));
    now();
    return Promise.resolve();
  }

  /** Takes `teaching` in place of what was taught, writes it, and reads the Book again through it. */
  private keepTaught(teaching: BookTeaching): void {
    this.deps.history.asks();
    this.take(teaching);
    this.ask();
  }

  private take(teaching: BookTeaching): void {
    this.teaching = teaching;
    this.deps.store.setState((state) => ({ teach: { ...state.teach, ...taughtIn(teaching), result: null } }));
    this.file.write(teaching);
  }

  /** Tells the system whose reading was waited for whether it was laid. */
  private settle(laid: boolean): void {
    const adopted = this.adopting;
    this.adopting = null;
    adopted?.(laid);
  }

  private send(event: TeachEvent): void {
    this.deps.store.setState((state) => ({ teach: { ...state.teach, state: teachReducer(state.teach.state, event) } }));
  }

  /** What the Book is read through now. */
  private get step(): TeachingStep {
    const { draft } = this.deps.store.getState();
    return { ...this.teaching, held: heldOf(draft), through: draft?.through ?? [] };
  }

  private ask(): void {
    this.send({ type: 'asked' });
    const now = this.step;
    const known = this.replies.find(({ step }) => sameStep(step, now));
    if (known) {
      this.again = false;
      this.replies = [known, ...this.replies.filter((each) => each !== known)];
      this.lay(known.reply);
      return;
    }
    if (this.running) {
      this.again = true;
      return;
    }
    void this.run();
  }

  /** Lays `reply`, the reading of what is taught now, over the Draft, and says what the fix or correction told of did. */
  private lay(reply: TeachReply): void {
    const { teaching, reporting } = this;
    const { read } = reply;
    const { draft } = this.deps.store.getState();
    // What the user typed over the words they then pointed at is what the statblock showed before.
    const before = draft && { ...draft, statblocks: draft.statblocks.map((statblock) => (statblock.id === reporting?.on?.id ? { ...statblock, fields: reporting.on.fields } : statblock)) };
    this.deps.edit({ type: 'teach', statblocks: read.statblocks, template: read.template, adopt: this.adopting !== null, pins: pinsOf(teaching), ...(read.schema ? { schema: read.schema, corrections: teaching.corrections ?? [] } : {}) });
    this.settle(true);
    this.deps.history.laid();
    this.reporting = null;
    const { step } = this.deps.store.getState().teach.state;
    const { candidates, next, settled } = reply.learning;
    if (step > 0) this.send({ type: 'read', step, found: candidates.length, next, settled, values: reply.values, fixes: reply.fixes });
    const result = reporting && resultOf(reporting.fix, teaching, reply, before, this.deps.store.getState().draft);
    if (result) this.deps.store.setState((state) => ({ teach: { ...state.teach, result } }));
  }

  /** `quiet`: nothing was taught, so the steps lay their reading over the Draft and teaching stays where it is, until something is taught meanwhile. */
  private async run(quiet = false): Promise<void> {
    this.running = true;
    let silent = quiet;
    try {
      do {
        // What the user's same turn teaches besides goes into this step.
        await Promise.resolve();
        this.again = false;
        silent &&= this.quiet;
        const { teaching, step } = this;
        /** The reading under way is of what is taught now. */
        const wanted = (): boolean => !this.stop.signal.aborted && !this.again && teaching === this.teaching;
        try {
          const reply = await this.deps.teach(step, this.stop.signal);
          if (!wanted()) continue;
          if (!silent || !this.counting) this.lay(reply);
          // The boxes drawn since the reading before have the frames this one gave them, in which it is the same.
          const told = new Set([...step.boxes, ...(step.held ?? [])].map(({ id }) => id));
          this.replies = [{ step: { ...step, held: this.step.held?.filter(({ id }) => told.has(id)) ?? [], through: this.step.through ?? [] }, reply }, ...this.replies].slice(0, REPLIES);
          if (silent) this.send({ type: 'surveyed', next: reply.learning.next, settled: reply.learning.settled, values: reply.values });
        } catch (error: unknown) {
          if (!wanted()) continue;
          this.settle(false);
          if (silent) console.error('[Atlas Books] The book could not be read again', error);
          else this.send({ type: 'failed', step: this.deps.store.getState().teach.state.step, message: messageOf(error) });
          this.reporting = null;
          this.deps.history.putBack((before) => this.take(before));
        }
      } while (this.again && !this.stop.signal.aborted);
    } finally {
      this.running = false;
    }
  }
}
