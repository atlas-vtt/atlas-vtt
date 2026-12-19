import type { StoreApi } from 'zustand/vanilla';
import type { ExtractionState } from '../extract/extractionState';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { DraftAction } from '../scanJob/book/draftReducer';
import { t } from '../i18n';
import { Autosave, type AutosaveTarget } from '../store/autosave';
import type { BoxedStatblock, BoxPart } from '../textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../worker/protocol';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import { drawnLast, NO_TEACHING, nothingTaught, pinsOf, toldOf, withAnswer, withBox, withFix, withFixes, withoutFixes, withPart, withPartOf, type BookTeaching, type Growing, type KeptTeaching, type Taught, type UnreadFix } from './bookTeaching';
import { HeldValues } from './heldValues';
import { fixResult } from './fixResult';
import { askedCandidate, teachReducer, type TeachEvent } from './teachMachine';

/**
 * Teaching a Book with text by boxing its statblocks and fixing their values, for its Extraction: the
 * one owner of the Book's teaching record, which it reads from the Book's file and writes back a
 * moment after each change. Every box, part, answer and fix reads the Book again in the worker (one
 * step at a time; changes made meanwhile are read in one more step), lays the statblocks found over
 * the Draft, the values the user confirmed kept, and says where teaching stands (`teachMachine`) and
 * what the last fix did (`fixResult`). A part drawn goes on the statblock drawn last, until the next
 * statblock or answer.
 */

export interface BookTeacherDeps {
  readonly store: StoreApi<ExtractionState>;
  readonly edit: (action: DraftAction) => void;
  readonly sha256: string;
  readonly files: AutosaveTarget<KeptTeaching> & {
    read(sha256: string): Promise<KeptTeaching | null>;
    changedAt(sha256: string): Promise<number>;
    /** The file beside the book's own, where what is taught goes while the book's own file cannot be read. */
    besidePath(sha256: string): string;
    readBeside(sha256: string): Promise<KeptTeaching | null>;
    writeBeside(value: KeptTeaching): Promise<void>;
  };
  /** Tells the user something in a notice. */
  readonly notify: (message: string) => void;
  /** One step: the Book read again through `teaching`. */
  readonly teach: (teaching: BookTeaching, signal: AbortSignal) => Promise<TeachReply>;
  readonly autosaveMs?: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BookTeacher {
  private teaching: BookTeaching = NO_TEACHING;
  /** Fixes the file holds that this version cannot read, written back with the teaching. */
  private unread: readonly UnreadFix[] = [];
  /** The Book has a teaching file that could not be read: nothing taught is written over it, but beside it (`besidePath`). */
  private held = false;
  private growing: Growing | null = null;
  private readonly loaded: Promise<void>;
  private readonly autosave: Autosave<KeptTeaching>;
  private readonly besideSave: Autosave<KeptTeaching>;
  private readonly stop = new AbortController();
  private running = false;
  private again = false;
  /** The next reading laid over the Draft brings its templates, as the Book was set to a game system: hears whether it was laid or failed. */
  private adopting: ((laid: boolean) => void) | null = null;
  /** The fix whose result the next step that reads it tells, and the Draft as it was when it was made. */
  private reporting: FieldFix | null = null;
  private reportFrom: BookDraft | null = null;
  private readonly heldValues = new HeldValues();
  /** The quiet reading under way only counts what teaching would ask (`resume`) and lays nothing over the Draft, until one must (`readAgain`). */
  private counting = false;

  constructor(private readonly deps: BookTeacherDeps) {
    this.autosave = new Autosave<KeptTeaching>(deps.files, 'teaching', deps.autosaveMs);
    this.besideSave = new Autosave<KeptTeaching>({ write: (kept) => deps.files.writeBeside(kept), remove: (sha256) => deps.files.remove(sha256) }, 'teaching', deps.autosaveMs);
    this.loaded = deps.files.read(deps.sha256).then(async (kept) => {
      if (kept) this.keep(kept);
      else if ((await deps.files.changedAt(deps.sha256)) > 0) await this.hold('its file holds no teaching this version can read');
      deps.store.setState((state) => ({ teach: { ...state.teach, fixes: this.teaching.fixes ?? [] } }));
    }).catch((error: unknown) => this.hold(error));
  }

  /** A step is under way. */
  get busy(): boolean {
    return this.running;
  }

  /** A statblock boxed whole, or its first part. */
  box(part: BoxPart): Promise<void> {
    return this.change(() => withBox(this.teaching, part));
  }

  /** Another part of the statblock drawn last; a statblock of its own where none was. */
  addPart(part: BoxPart): Promise<void> {
    return this.change(() => withPart(this.teaching, this.growing, part));
  }

  /** The candidate asked about is a statblock as boxed, or none. */
  answer(verdict: 'yes' | 'no'): Promise<void> {
    const candidate = this.asked();
    return candidate ? this.change(() => withAnswer(this.teaching, { candidate, verdict })) : Promise.resolve();
  }

  /** The candidate asked about is a statblock, boxed as `part` (and the parts drawn after it). */
  adjust(part: BoxPart): Promise<void> {
    const candidate = this.asked();
    return candidate ? this.change(() => withAnswer(this.teaching, { candidate, verdict: 'adjust', to: { parts: [part] } })) : Promise.resolve();
  }

  /**
   * One value of one statblock fixed or confirmed; the next step tells what a fix did, and nothing of a confirmation.
   * `here` sets the value on its statblock where the step reaches it not (`HeldValues`), and counts in what the fix did.
   */
  fix(fix: FieldFix, here?: () => void): Promise<void> {
    return this.change(() => ({ teaching: withFix(this.teaching, fix), growing: this.growing }), toldOf([fix]), here && (() => this.heldValues.hold(fix, here)));
  }

  /** `part` added to the statblock first, which the fix reached outside of; then the fix, on the statblock so grown. */
  fixWithPart(fix: FieldFix, part: BoxPart): Promise<void> {
    let grownFix = fix;
    return this.change(() => {
      const grown = withPartOf(this.teaching, fix.statblock, part);
      grownFix = { ...fix, statblock: grown.statblock };
      return { teaching: withFix(grown.teaching, grownFix), growing: null };
    }, () => grownFix);
  }

  /** Several values fixed or confirmed at once (a statblock confirmed whole); its result is told as one fix's would be. */
  fixAll(fixes: readonly FieldFix[]): Promise<void> {
    return this.change(() => ({ teaching: withFixes(this.teaching, fixes), growing: this.growing }), toldOf(fixes));
  }

  /** The fixes `drop` names taken back; the result of the last fix goes with them. */
  unfix(drop: (fix: FieldFix) => boolean): Promise<void> {
    return this.change(() => ({ teaching: withoutFixes(this.teaching, drop), growing: this.growing }), null);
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
   * quietly, as it was first read, and laid over the Draft. `adopted`: the
   * Book was set to a game system, whose templates the reading brings into the Draft; it hears whether that reading was
   * laid, or failed and the Draft kept what it had. A later system takes the place of one whose reading is under way.
   */
  async readAgain(adopted?: (laid: boolean) => void): Promise<void> {
    await this.loaded;
    if (this.stop.signal.aborted) return;
    if (adopted) {
      this.settle(false);
      this.adopting = adopted;
    }
    this.counting = false;
    if (!this.quiet) this.ask();
    else if (this.running) this.again = true;
    else void this.run(true);
  }

  async flush(): Promise<void> {
    await Promise.all([this.autosave.flush(), this.besideSave.flush()]);
  }

  /** The Book is forgotten: no step goes on and the record's files go. */
  async forget(): Promise<void> {
    this.stop.abort();
    await Promise.all([this.autosave.remove(this.deps.sha256), this.besideSave.remove(this.deps.sha256)]);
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

  private asked(): BoxedStatblock | null {
    const candidate = askedCandidate(this.deps.store.getState().teach.state);
    return candidate ? { parts: candidate.parts } : null;
  }

  /** `reported`: the fix whose result the step tells, `null` for none; the result told before goes with any change, so its Undo is never the next thing done's. */
  private async change(make: () => Taught, reported: FieldFix | (() => FieldFix) | null = null, here?: () => void): Promise<void> {
    await this.loaded;
    if (this.stop.signal.aborted) return;
    if (reported) this.reportFrom = this.deps.store.getState().draft;
    here?.();
    const before = this.teaching;
    const { teaching, growing } = make();
    this.teaching = teaching;
    this.growing = growing;
    this.reporting = typeof reported === 'function' ? reported() : reported;
    const fixes = teaching.fixes ?? [];
    this.deps.store.setState((state) => ({ teach: { ...state.teach, drawing: drawnLast(teaching, growing), fixes, result: null } }));
    if (teaching === before) return;
    (this.held ? this.besideSave : this.autosave).schedule({ sha256: this.deps.sha256, teaching, unread: this.unread });
    this.ask();
  }

  private keep(kept: KeptTeaching): void {
    this.teaching = kept.teaching;
    this.unread = kept.unread ?? [];
  }

  /** The Book's teaching file could not be read: it stays as it is, and teaching goes on from what was taught beside it before, if anything was. */
  private async hold(why: unknown): Promise<void> {
    this.held = true;
    console.error('[Atlas Statblock Importer] The teaching could not be read; what is taught now is saved beside it', why);
    const { files, sha256 } = this.deps;
    this.deps.notify(t('teach.held', { file: files.besidePath(sha256) }));
    const beside = await files.readBeside(sha256).catch(() => null);
    if (beside) this.keep(beside);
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

  /** What the fix `fix` did in the reading `reply` just laid over the Draft that was `before`. */
  private report(fix: FieldFix, teaching: BookTeaching, reply: TeachReply, before: BookDraft | null): void {
    this.reporting = null;
    this.reportFrom = null;
    const after = this.deps.store.getState().draft;
    const result = before && after ? fixResult(fix, teaching.fixes ?? [], reply.fixes, before, after) : null;
    if (result) this.deps.store.setState((state) => ({ teach: { ...state.teach, result } }));
  }

  /** `quiet`: nothing was taught, so the steps lay their reading over the Draft and teaching stays where it is, until something is taught meanwhile. */
  private async run(quiet = false): Promise<void> {
    this.running = true;
    let silent = quiet;
    try {
      do {
        this.again = false;
        silent &&= this.quiet;
        const { step } = this.deps.store.getState().teach.state;
        try {
          const { teaching } = this;
          const reporting = this.reporting;
          const reply = await this.deps.teach(teaching, this.stop.signal);
          if (this.stop.signal.aborted || this.again) continue;
          const before = (reporting && this.reportFrom) ?? this.deps.store.getState().draft;
          if (!silent || !this.counting) {
            this.deps.edit({ type: 'teach', statblocks: reply.read.statblocks, template: reply.read.template, adopt: this.adopting !== null, pins: pinsOf(teaching) });
            this.heldValues.settle(teaching, reply.fixes);
            this.settle(true);
            if (reporting) this.report(reporting, teaching, reply, before);
          }
          const { candidates, next, settled } = reply.learning;
          this.send(silent ? { type: 'surveyed', next, settled, values: reply.values } : { type: 'read', step, found: candidates.length, next, settled, values: reply.values, fixes: reply.fixes });
        } catch (error: unknown) {
          if (this.stop.signal.aborted) continue;
          this.heldValues.failed();
          this.settle(false);
          if (silent) console.error('[Atlas Statblock Importer] The book could not be read again', error);
          else this.send({ type: 'failed', step, message: messageOf(error) });
        }
      } while (this.again && !this.stop.signal.aborted);
    } finally {
      this.running = false;
    }
  }
}
