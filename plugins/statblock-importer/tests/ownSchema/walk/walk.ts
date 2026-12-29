import { difference, numbersLost, seen, workLost, wrongInDraft, wrongInVault } from './walkRules';
import { BESIDE, DONE, isDone, walkOf, type Step } from './walkSteps';
import { notesIn, walkWorld, type WalkBook, type WalkWorld } from './walkWorld';

/** A walk of a user's acts through a book, checked after each step, and the shortest one that still fails. */

export interface Failure {
  readonly at: number;
  readonly wrong: string;
}

/** The last act taken back gives what stood before it, and done again what it made. */
async function thereAndBack(world: WalkWorld, before: readonly string[], after: readonly string[]): Promise<string | null> {
  const { history } = world.extraction();
  if (!history.undo()) return 'nothing to take back';
  await world.rest();
  const back = difference(before, seen(world));
  if (back) return `taken back: ${back}`;
  if (!history.redo()) return 'nothing to do again';
  await world.rest();
  const again = difference(after, seen(world));
  return again && `done again: ${again}`;
}

/** Every step taken back gives the `start`, where that is known, and all of them done again the present. */
async function allTheWay(world: WalkWorld, start: readonly string[] | null): Promise<string | null> {
  const { history } = world.extraction();
  const now = seen(world);
  let steps = 0;
  while (history.undo()) {
    steps++;
    await world.rest();
  }
  const first = start && difference(start, seen(world));
  if (first) return `all ${steps} steps taken back: ${first}`;
  // One that changes nothing once the book was read is passed over, so there may be fewer than were taken back.
  let last = difference(now, seen(world));
  for (let step = 0; step < steps && last !== null && history.redo(); step++) {
    await world.rest();
    last = difference(now, seen(world));
  }
  return last && `all ${steps} steps done again: ${last}`;
}

export async function walk(book: WalkBook, steps: readonly Step[]): Promise<Failure | null> {
  const world = await walkWorld(book);
  let start: readonly string[] | null = seen(world);
  // After an answer that failed the page shows the reading before it, until the next.
  let behind = false;
  // Statblocks were bound to their frames, or no longer are: what stands around them is as it was read before, until the next.
  let loosened: number | null = null;
  const step = (): number => world.extraction().store.getState().teach.state.step;
  try {
    for (const [at, [kind, ...by]] of steps.entries()) {
      const before = world.draft();
      const stale = behind || world.holding() || loosened === step();
      const written = world.extraction().store.getState().lastImport;
      const said = world.extraction().teacher?.taught?.corrections ?? [];
      const [shown, notes] = [seen(world), notesIn(world.files())];
      const wrong = await (async (): Promise<string | null> => {
        if (kind === 'reopens') {
          const left = await world.reopen();
          [start, behind] = [seen(world), false];
          return workLost(left, world.draft(), kind, null) ?? wrongInDraft(world);
        }
        const on = await (isDone(kind) ? DONE[kind] : BESIDE[kind])(world, by);
        await world.rest();
        if (kind === 'imports' || kind === 'undoesImport' || kind === 'ticksAll' || kind === 'ticks') loosened = step();
        const reading = world.extraction().store.getState().teach.state.phase.kind;
        behind = reading === 'failed' || (behind && reading !== 'settled' && reading !== 'asking');
        const lost = workLost(before, world.draft(), kind, on) ?? (world.holding() || behind ? null : wrongInDraft(world));
        if (lost) return lost;
        if (kind === 'imports') {
          const { saving } = world.extraction().store.getState();
          // A note taken in may name a token's picture that went with an import taken back.
          const gonePicture = saving.kind === 'partial' && world.tookNotes() && saving.failed.every(({ reason }) => reason.includes('has no picture at'));
          if (saving.kind !== 'idle' && !gonePicture) return `the import ends as ${JSON.stringify(saving)}`;
          const gone = notes.filter((path) => !world.files().has(path));
          if (gone.length > 0) return `the import lost ${gone.join()}`;
          // One the user called off, or with nothing to write, leaves the notes as they are.
          return world.extraction().store.getState().lastImport === written ? null : wrongInVault(world);
        }
        if (!isDone(kind) && kind !== 'undoes' && kind !== 'redoes') {
          // What the vault says goes into every step.
          if (kind === 'editsNote' || kind === 'movesNote' || kind === 'undoesImport') start = null;
          return null;
        }
        if (world.holding() || world.failing() || behind) return null;
        // A second word on one statblock takes the place of its first, for those that followed it too.
        if (kind === 'pointsAtNumber' && book.labelled && !said.some(({ statblock, correction }) => correction.kind === 'role' && statblock.id === on)) {
          const taken = numbersLost(before, world.draft(), on);
          if (taken) return taken;
        }
        const now = seen(world);
        return isDone(kind) && !stale && by[4] < 0.3 && difference(shown, now) !== null ? await thereAndBack(world, shown, now) : null;
      })();
      if (kind === 'imports') start = null;
      if (wrong) return { at, wrong };
    }
    await world.release();
    world.fail(false);
    behind ||= world.extraction().store.getState().teach.state.phase.kind === 'failed';
    const wrong = behind || loosened === step() ? null : await allTheWay(world, start);
    return wrong ? { at: steps.length, wrong } : null;
  } catch (error: unknown) {
    return { at: steps.length, wrong: error instanceof Error ? error.stack ?? error.message : String(error) };
  } finally {
    await world.release();
    await world.extraction().dispose();
  }
}

/** The steps left once none can be taken out and the walk still fails, within `tries` walks. */
async function shortest(book: WalkBook, steps: readonly Step[], failure: Failure, tries: number): Promise<{ readonly steps: readonly Step[]; readonly failure: Failure }> {
  let kept = { steps: steps.slice(0, failure.at + 1), failure };
  for (let size = Math.ceil(kept.steps.length / 2), left = tries; size >= 1 && left > 0; size = size === 1 ? 0 : Math.floor(size / 2)) {
    for (let at = 0; at < kept.steps.length && left > 0; left--) {
      const fewer = [...kept.steps.slice(0, at), ...kept.steps.slice(at + size)];
      const still = await walk(book, fewer);
      if (still) kept = { steps: fewer.slice(0, still.at + 1), failure: still };
      else at += size;
    }
  }
  return kept;
}

/** Walks of `length` steps from each seed; what goes wrong in the first that fails, by its shortest steps. */
export async function wrongIn(book: WalkBook, seeds: readonly number[], length: number, tries = 60): Promise<string | null> {
  for (const seed of seeds) {
    const steps = walkOf(seed, length);
    const failure = await walk(book, steps);
    if (!failure) continue;
    const least = await shortest(book, steps, failure, tries);
    return `seed ${seed}, step ${failure.at} of ${length}: ${failure.wrong}\nshortest: ${JSON.stringify(least.steps)}\n${least.failure.wrong}`;
  }
  return null;
}
