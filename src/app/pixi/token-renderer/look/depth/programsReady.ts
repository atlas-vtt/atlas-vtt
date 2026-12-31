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

const notify = (): void => { for (const hear of heard) hear(); };

function ask(outlines: Outlines): void {
  if (crashed || mainStates.has(outlines)) return;
  mainStates.set(outlines, 'linking');
  wholeStates.set(outlines, 'linking');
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
      // Transient loss (sleep, background tab, context limit): stay flat for now and allow a retry rather than freezing or refusing forever.
      if (mainStates.get(outlines) === 'linking') mainStates.delete(outlines);
      if (wholeStates.get(outlines) === 'linking') wholeStates.delete(outlines);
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
