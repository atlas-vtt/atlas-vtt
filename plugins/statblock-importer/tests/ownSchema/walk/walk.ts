import { numbersLost, printedWrong, reachesOut, readingLost, workLost, type Deed } from './walkDeeds';
import { difference, seen, wrongInDraft, wrongInVault } from './walkRules';
import { BESIDE, DONE, isDone, walkOf, type Kind, type Step } from './walkSteps';
import { notesIn, walkDesk, walkWorld, type WalkBook, type WalkWorld } from './walkWorld';

/** A walk of a user's acts through one book, or through several open over one vault, checked after each step, and the shortest one that still fails. */

export interface Failure {
  readonly at: number;
  readonly wrong: string;
}

/** Steps of the vault, which go into every step made before. */
const FOLLOWED: ReadonlySet<Kind> = new Set(['imports', 'importsTwice', 'editsNote', 'movesNote', 'undoesImport']);
/** Statblocks were bound to their frames, or are no longer: what nobody worked on around them is as it was read before, until the next reading. */
const LOOSENS: ReadonlySet<Kind> = new Set(['imports', 'importsTwice', 'undoesImport', 'ticksAll', 'ticks', 'editsNote']);

/** One of the books of a walk, and what is known of it. */
export class Walked {
  private start: readonly string[] | null;
  private loosened: number | null = null;

  constructor(private readonly world: WalkWorld) {
    this.start = seen(world);
  }

  private get reading(): string {
    return this.world.extraction().store.getState().teach.state.phase.kind;
  }

  private get read(): number {
    return this.world.extraction().store.getState().teach.state.step;
  }

  /** What is wrong once `kind` is done `by` these numbers. */
  async step([kind, ...numbers]: Step): Promise<string | null> {
    const { world } = this;
    if (kind === 'reopens') return this.reopens();
    const by = numbers.slice(0, 5) as unknown as Parameters<(typeof DONE)['boxes']>[1];
    const [before, shown, notes, stale] = [world.draft(), seen(world), notesIn(world.files()), world.holding() || this.loosened === this.read];
    const said = world.extraction().teacher?.taught?.corrections ?? [];
    const [written, readBefore, readingBefore] = [world.extraction().store.getState().lastImport, this.read, this.reading];
    const on = await (isDone(kind) ? DONE[kind] : BESIDE[kind])(world, by);
    await world.rest();
    if (LOOSENS.has(kind)) this.loosened = this.read;
    if (FOLLOWED.has(kind)) this.start = null;
    const failed = this.reading === 'failed' && (this.read !== readBefore || readingBefore !== 'failed');
    if (failed && !stale && kind !== 'letsWorkerGo') {
      const left = difference(shown, seen(world));
      if (left) return `a reading that failed changed something: ${left}`;
    }
    const deed: Deed = { before, after: world.draft(), kind, on };
    const lost = (failed ? null : workLost(deed)) ?? (world.holding() ? null : wrongInDraft(world, this.loosened === this.read));
    if (lost) return lost;
    if (kind === 'imports' || kind === 'importsTwice') return this.imported(notes, written);
    if (!isDone(kind) || world.holding() || failed) return null;
    return (stale ? null : this.changed(deed, by[1], said.some(({ statblock, correction }) => correction.kind === 'role' && statblock.id === on))) ?? (!stale && by[4] < 0.3 ? await this.thereAndBack(shown) : null);
  }

  /** The step changed no more than it was to; a second word on one statblock takes the place of its first, for those that followed it too. */
  private changed(deed: Deed, by: number, again: boolean): string | null {
    if (deed.kind === 'pointsAtNumber' && !again) return numbersLost(deed, ['hp', 'ac', 'initiative'][Math.floor(by * 3)] ?? 'hp');
    if (deed.kind === 'marksAsPrinted') return printedWrong(deed);
    return reachesOut(deed) ?? readingLost(deed);
  }

  private async reopens(): Promise<string | null> {
    const left = await this.world.reopen();
    this.start = seen(this.world);
    return workLost({ before: left, after: this.world.draft(), kind: 'reopens', on: null }) ?? wrongInDraft(this.world);
  }

  private imported(notes: readonly string[], written: unknown): string | null {
    const { saving, lastImport } = this.world.extraction().store.getState();
    // Atlas may refuse a token once.
    if (saving.kind !== 'idle' && !(saving.kind === 'partial' && saving.failed.every(({ reason }) => reason === 'Atlas could not make the token.' || reason === 'Atlas could not change the token.'))) return `the import ends as ${JSON.stringify(saving)}`;
    const gone = notes.filter((path) => !this.world.files().has(path));
    if (gone.length > 0) return `the import lost ${gone.join()}`;
    // One the user called off, or with nothing to write, leaves the notes as they are.
    return saving.kind !== 'idle' || lastImport === written ? null : wrongInVault(this.world);
  }

  /** The last act taken back gives what stood before it, and done again what it made. */
  private async thereAndBack(before: readonly string[]): Promise<string | null> {
    const { world } = this;
    const [{ history }, after] = [world.extraction(), seen(world)];
    if (world.failing() || difference(before, after) === null) return null;
    if (!history.undo()) return 'nothing to take back';
    await world.rest();
    const back = difference(before, seen(world));
    if (back) return `taken back: ${back}`;
    if (!history.redo()) return 'nothing to do again';
    await world.rest();
    const again = difference(after, seen(world));
    return again && `done again: ${again}`;
  }

  /** Every step taken back gives what stood at first, where that is known, and all of them done again the present. */
  async allTheWay(): Promise<string | null> {
    const { world } = this;
    await world.release();
    world.fail(false);
    if (this.loosened === this.read) return null;
    const { history } = world.extraction();
    const now = seen(world);
    let steps = 0;
    while (history.undo()) {
      steps++;
      await world.rest();
    }
    const first = this.start && difference(this.start, seen(world));
    if (first) return `all ${steps} steps taken back: ${first}`;
    // One that changes nothing once the book was read is passed over, so there may be fewer than were taken back.
    let last = difference(now, seen(world));
    for (let step = 0; step < steps && last !== null && history.redo(); step++) {
      await world.rest();
      last = difference(now, seen(world));
    }
    return last && `all ${steps} steps done again: ${last}`;
  }
}

export async function walk(books: readonly WalkBook[], steps: readonly Step[]): Promise<Failure | null> {
  const desk = walkDesk();
  const worlds: WalkWorld[] = [];
  let at = 0;
  try {
    for (const [index, book] of books.entries()) worlds.push(await walkWorld(book, desk, index));
    const walked = worlds.map((world) => new Walked(world));
    for (const world of worlds) await world.drawsMost();
    for (; at < steps.length; at++) {
      const step = steps[at];
      const wrong = step && await walked[Math.floor(step[6] * walked.length)]?.step(step);
      if (wrong) return { at, wrong };
    }
    for (const each of walked) {
      const wrong = await each.allTheWay();
      if (wrong) return { at, wrong };
    }
    return null;
  } catch (error: unknown) {
    return { at, wrong: error instanceof Error ? error.stack ?? error.message : String(error) };
  } finally {
    for (const world of worlds) {
      await world.release();
      await world.extraction().dispose();
    }
  }
}

/** The steps left once none can be taken out and the walk still fails, within `tries` walks. */
async function shortest(books: readonly WalkBook[], steps: readonly Step[], failure: Failure, tries: number): Promise<{ readonly steps: readonly Step[]; readonly failure: Failure }> {
  let kept = { steps: steps.slice(0, failure.at + 1), failure };
  for (let size = Math.ceil(kept.steps.length / 2), left = tries; size >= 1 && left > 0; size = size === 1 ? 0 : Math.floor(size / 2)) {
    for (let at = 0; at < kept.steps.length && left > 0; left--) {
      const fewer = [...kept.steps.slice(0, at), ...kept.steps.slice(at + size)];
      const still = await walk(books, fewer);
      if (still) kept = { steps: fewer.slice(0, still.at + 1), failure: still };
      else at += size;
    }
  }
  return kept;
}

/** Walks of `length` steps from each seed; what goes wrong in the first that fails, by its shortest steps. */
export async function wrongIn(books: readonly WalkBook[], seeds: readonly number[], length: number, tries = 60): Promise<string | null> {
  for (const seed of seeds) {
    const steps = walkOf(seed, length);
    const failure = await walk(books, steps);
    if (!failure) continue;
    const least = await shortest(books, steps, failure, tries);
    return `seed ${seed}, step ${failure.at} of ${length}: ${failure.wrong}\nshortest: ${JSON.stringify(least.steps)}\n${least.failure.wrong}`;
  }
  return null;
}
