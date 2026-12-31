import { compilesSlowly, linkAhead } from './linkAhead';
import type { Outlines } from './placeGlsl';

type State = 'linking' | 'ready' | 'refused';
const states = new Map<Outlines, State>();
const heard = new Set<() => void>();
/** One set after the other: the one a token waits for is not slowed down by the rest. */
let line: Promise<void> = Promise.resolve();

function ask(outlines: Outlines): void {
  if (states.has(outlines)) return;
  states.set(outlines, 'linking');
  line = line.then(() => linkAhead(outlines)).catch(() => true).then((linked) => {
    states.set(outlines, linked ? 'ready' : 'refused');
    for (const hear of heard) hear();
  });
}

/**
 * Whether tokens whose outlines are read as `outlines` says can be drawn with depth without stopping the window. Where
 * they cannot yet, their programs are compiled in the background, and after them the others: another quality, or art
 * that moves, finds its own there.
 */
export function programsReady(outlines: Outlines): boolean {
  if (!compilesSlowly()) return true;
  ask(outlines);
  for (const other of ['mapped', 'combined', 'live'] as const) ask(other);
  return states.get(outlines) === 'ready';
}

/** Calls `hear` whenever more programs are ready. */
export function onProgramsReady(hear: () => void): void {
  heard.add(hear);
}
