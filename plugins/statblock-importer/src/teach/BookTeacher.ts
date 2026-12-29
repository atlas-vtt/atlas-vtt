import type { StoreApi } from 'zustand/vanilla';
import type { ExtractionState } from '../extract/extractionState';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { DraftAction } from '../scanJob/book/draftReducer';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../worker/protocol';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import { statblockAt } from '../scanJob/book/ground';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import { messageOf } from '../scanJob/book/bookSave';
import { NO_TEACHING, nothingTaught, pinsOf, toldOf, withAnswer, withCorrection, withFix, withFixes, withFrame, withoutCorrection, withoutFixes, withoutFrame, type BookTeaching } from './bookTeaching';
import { TeachingFile, type TeachingFiles } from './TeachingFile';
import { framePlace, type BookHistory, type Moment } from './BookHistory';
import { beforeEdit, withEdit, type TaughtEdit } from './editFixes';
import { HeldValues, type HeldValue } from './heldValues';
import { resultOf, taughtIn } from './taughtView';
import { askedCandidate, teachReducer, type TeachEvent } from './teachMachine';

/**
 * Teaching a Book with text by boxing its statblocks and fixing their values, or saying what words of its page are, for
 * its Extraction: the one owner of the Book's teaching record, which it reads from the Book's file and writes back a
 * moment after each change. Every box, answer and fix reads the Book again in the worker (one step at a time; changes
 * made meanwhile are read in one more step), lays the statblocks found over the Draft, the values the user confirmed
 * kept, and says where teaching stands (`teachMachine`) and what the last fix did (`resultOf`). Each change is one step
 * back (`BookHistory`).
 */

export interface BookTeacherDeps {
  readonly store: StoreApi<ExtractionState>;
  readonly edit: (action: DraftAction) => void;
  readonly history: Pick<BookHistory, 'step' | 'quietly' | 'late' | 'lateTaught'>;
  readonly sha256: string;
  readonly files: TeachingFiles;
  /** Tells the user something in a notice. */
  readonly notify: (message: string) => void;
  /** One step: the Book read again through `teaching`. */
  readonly teach: (teaching: BookTeaching, signal: AbortSignal) => Promise<TeachReply>;
  readonly autosaveMs?: number;
}

export class BookTeacher {
  private teaching: BookTeaching = NO_TEACHING;
  private readonly loaded: Promise<void>;
  private ready = false;
  /** The teaching whose reading lies over the Draft as it is; `null` while that is not known. */
  private laid: BookTeaching | null = null;
  private readonly file: TeachingFile;
  private readonly stop = new AbortController();
  private running = false;
  private again = false;
  /** The next reading laid over the Draft brings its templates, as the Book was set to a game system: hears whether it was laid or failed. */
  private adopting: ((laid: boolean) => void) | null = null;
  /** The fix or correction whose result the next step that reads it tells, and the Draft as it was when it was made. */
  private reporting: { readonly fix: FieldFix | BookCorrection; readonly from: BookDraft } | null = null;
  private readonly heldValues: HeldValues;
  /** The quiet reading under way only counts what teaching would ask (`resume`) and lays nothing over the Draft, until one must (`readAgain`). */
  private counting = false;

  constructor(private readonly deps: BookTeacherDeps) {
    this.heldValues = new HeldValues(deps.history);
    this.file = new TeachingFile(deps.files, deps.sha256, deps.notify, deps.autosaveMs);
    this.loaded = this.file.read().then((teaching) => {
      this.teaching = teaching;
      // What was read before anything was taught is what the Draft was made from.
      if (nothingTaught(teaching)) this.laid = teaching;
      this.ready = true;
      deps.store.setState((state) => ({ teach: { ...state.teach, ...taughtIn(teaching) } }));
    });
  }

  /** A step is under way. */
  get busy(): boolean {
    return this.running;
  }

  /** What is taught, and whether its reading lies over the Draft; `null` until the Book's file is read. */
  get taught(): Pick<Moment, 'teaching' | 'read'> | null {
    return this.ready ? { teaching: this.teaching, read: this.laid === this.teaching } : null;
  }

  /** The user framed a statblock as `to`, which stood as `was`; `null` for one boxed for the first time. */
  frame(was: BoxedStatblock | null, to: BoxedStatblock): Promise<void> {
    return this.change(to, () => withFrame(this.teaching, was, to));
  }

  /** The user removed the statblock that stood as `was`. */
  unframe(was: BoxedStatblock): Promise<void> {
    return this.change(was, () => withoutFrame(this.teaching, was));
  }

  /** The candidate asked about is a statblock as framed, or none, which the Draft then holds no more. */
  answer(verdict: 'yes' | 'no'): Promise<void> {
    const candidate = askedCandidate(this.deps.store.getState().teach.state);
    if (!candidate) return Promise.resolve();
    const asked: BoxedStatblock = { parts: candidate.parts };
    return this.change(asked, () => {
      const refused = verdict === 'no' ? statblockAt(this.deps.store.getState().draft?.statblocks ?? [], asked) : null;
      if (refused) this.deps.edit({ type: 'removeStatblock', id: refused.id });
      return withAnswer(this.teaching, { candidate: asked, verdict });
    });
  }

  /** Teaching as it stood at another time, whose reading the Draft holds again where it held it then (`Moment.read`) and is read for the same game system. */
  restore({ teaching, read }: Pick<Moment, 'teaching' | 'read'>): void {
    if (teaching === this.teaching) return;
    this.reporting = null;
    this.laid = read && this.adopting === null ? teaching : null;
    this.keepTaught(teaching);
  }

  /**
   * One value of one statblock fixed or confirmed; the next step tells what a fix did, and nothing of a confirmation.
   * `here` is the value set on its statblock where the step reaches it not (`HeldValues`), and counts in what the fix did.
   */
  fix(fix: FieldFix, here?: HeldValue): Promise<void> {
    if (here) this.heldValues.hold(fix, here);
    return this.change(fix.statblock, () => withFix(this.teaching, fix), toldOf([fix]));
  }

  /** What an edit in the sheet made before teaches: a part of that edit, wherever it stands among the user's steps by now, and no step of its own. */
  async edited(edit: TaughtEdit): Promise<void> {
    await this.loaded;
    const { draft } = this.deps.store.getState();
    if (!draft || this.stop.signal.aborted) return;
    const taught = withEdit(edit);
    this.deps.history.lateTaught(taught);
    const teaching = taught(this.teaching, draft.statblocks);
    if (teaching === this.teaching) return;
    const fix = toldOf(teaching.fixes ?? []);
    this.reporting = fix && { fix, from: beforeEdit(edit, draft) };
    this.keepTaught(teaching);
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
    this.laid = null;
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
      this.deps.history.step(framePlace(draft, about), () => {
        const teaching = make();
        this.reporting = reported && draft && { fix: reported, from: draft };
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
    this.teaching = teaching;
    this.deps.store.setState((state) => ({ teach: { ...state.teach, ...taughtIn(teaching), result: null } }));
    this.file.write(teaching);
    this.ask();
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

  private ask(): void {
    this.send({ type: 'asked' });
    if (this.running) {
      this.again = true;
      return;
    }
    void this.run();
  }

  /** What the fix or correction told of did in the reading `reply` just laid over the Draft. */
  private report(teaching: BookTeaching, reply: TeachReply): void {
    const { reporting } = this;
    this.reporting = null;
    const result = reporting && resultOf(reporting.fix, teaching, reply, reporting.from, this.deps.store.getState().draft);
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
        const { step } = this.deps.store.getState().teach.state;
        try {
          const { teaching } = this;
          const reply = await this.deps.teach(teaching, this.stop.signal);
          if (this.stop.signal.aborted || this.again) continue;
          if (this.laid !== teaching && (!silent || !this.counting)) {
            this.deps.edit({ type: 'teach', statblocks: reply.read.statblocks, template: reply.read.template, adopt: this.adopting !== null, pins: pinsOf(teaching), ...(reply.read.schema ? { schema: reply.read.schema } : {}) });
            this.laid = teaching;
            this.heldValues.settle(teaching, reply.fixes);
            this.settle(true);
            this.report(teaching, reply);
          }
          const { candidates, next, settled } = reply.learning;
          this.send(silent ? { type: 'surveyed', next, settled, values: reply.values } : { type: 'read', step, found: candidates.length, next, settled, values: reply.values, fixes: reply.fixes });
        } catch (error: unknown) {
          if (this.stop.signal.aborted) continue;
          this.heldValues.settle(this.teaching, []);
          this.settle(false);
          if (silent) console.error('[Atlas Books] The book could not be read again', error);
          else this.send({ type: 'failed', step, message: messageOf(error) });
        }
      } while (this.again && !this.stop.signal.aborted);
    } finally {
      this.running = false;
    }
  }
}
