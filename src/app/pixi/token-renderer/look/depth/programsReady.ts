import { compilesSlowly, linkOutlines, releaseLinkContext, type LinkStage } from './linkAhead';
import type { Outlines } from './placeGlsl';

type State = 'linking' | 'ready' | 'refused';
const mainStates = new Map<Outlines, State>();
const wholeStates = new Map<Outlines, State>();
const heard = new Set<() => void>();
/** One set after the other: the one a token waits for is not slowed down by the rest. */
let line: Promise<void> = Promise.resolve();
let pending = 0;
let crashed = false;
/** Sets asked for a second time after the browser took the context away, for sleep say: a third time would be a crash of theirs. */
const askedAgain = new Set<Outlines>();
/** How long the browser gets to have its graphics back, in milliseconds. */
const ASK_AGAIN_MS = 3000;

const notify = (): void => { for (const hear of heard) hear(); };

function ask(outlines: Outlines): void {
  if (crashed || (mainStates.has(outlines) && wholeStates.has(outlines))) return;
  for (const states of [mainStates, wholeStates]) if (!states.has(outlines)) states.set(outlines, 'linking');
  pending++;
  line = line.then(async () => {
    if (crashed) {
      mainStates.set(outlines, 'refused');
      wholeStates.set(outlines, 'refused');
      notify();
      return;
    }
    const onStage = (stage: LinkStage, linked: boolean): void => {
      const target = stage === 'main' ? mainStates : wholeStates;
      target.set(outlines, linked ? 'ready' : 'refused');
      notify();
    };
    const outcome = await linkOutlines(outlines, onStage).catch(() => 'unavailable' as const);
    if (outcome === 'crashed') {
      crashed = true;
      if (mainStates.get(outlines) === 'linking') mainStates.set(outlines, 'refused');
      if (wholeStates.get(outlines) === 'linking') wholeStates.set(outlines, 'refused');
      notify();
    } else if (outcome === 'failed') {
      if (mainStates.get(outlines) === 'linking') mainStates.set(outlines, 'refused');
      if (wholeStates.get(outlines) === 'linking') wholeStates.set(outlines, 'refused');
      notify();
    } else if (outcome === 'retry' || outcome === 'unavailable') {
      // Sleep, a hidden window or too many contexts: once more by itself, as no token may be drawn anew that would ask.
      const last = askedAgain.has(outlines);
      for (const states of [mainStates, wholeStates]) if (last && states.get(outlines) === 'linking') states.set(outlines, 'refused');
      if (last) return;
      askedAgain.add(outlines);
      window.setTimeout(() => {
        for (const states of [mainStates, wholeStates]) if (states.get(outlines) === 'linking') states.delete(outlines);
        ask(outlines);
      }, ASK_AGAIN_MS);
    }
  }).finally(() => {
    pending--;
    if (pending === 0) releaseLinkContext();
  });
}

function queue(outlines: Outlines): void {
  ask(outlines);
  for (const other of ['mapped', 'combined', 'live'] as const) ask(other);
}

/** Whether `warmDepthPrograms` has nothing to do any more. */
export const programsWarm = (outlines: Outlines): boolean => mainStates.has(outlines) || !compilesSlowly();

/** Starts compiling `outlines` (and the remaining sets after it) in the background on slow-compiling devices. */
export function warmDepthPrograms(outlines: Outlines): void {
  if (!compilesSlowly()) return;
  queue(outlines);
}

/**
 * Whether opaque tokens whose outlines are read as `outlines` says can be drawn with depth without stopping the window.
 * Where they cannot yet, their programs are compiled in the background, and after them the others.
 */
export function programsReady(outlines: Outlines): boolean {
  if (!compilesSlowly()) return true;
  queue(outlines);
  return mainStates.get(outlines) === 'ready';
}

/** Whether the combined `whole` pass (used for translucent tokens) is ready for `outlines` without blocking. */
export function wholeProgramReady(outlines: Outlines): boolean {
  if (!compilesSlowly()) return true;
  queue(outlines);
  return wholeStates.get(outlines) === 'ready';
}

/** Calls `hear` whenever more programs are ready. Returns a function that stops listening. */
export function onProgramsReady(hear: () => void): () => void {
  heard.add(hear);
  return () => { heard.delete(hear); };
}
