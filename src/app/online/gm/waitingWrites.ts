import { isHistoryTransactionOpen, onHistoryTransactionClosed, type HistoryHost } from '../../stores/history';
import { afterOpenStep, queueOfOpenStep } from '../../stores/history/openStep';
import type { Timers } from '../../utils/workerTimers';
import { WRITE_WAIT_MS } from '../protocol/index.ts';

/** How many requests of one player wait at most, whatever they ask; one more is not taken. */
export const MAX_WAITING_WRITES = 16;

/** What a player asked the GM's Atlas to write. */
export interface PlayerWrite {
  readonly from: string;
  /** Writes it, checked by what holds then: the scene, the owner, a pause and every limit may be others since it was asked. */
  write(): void;
  /** It is not written: its player has too much waiting, or it waited longer than their page does. */
  missed?(): void;
  /** Their page waits for the answer however long that takes, and whoever asks keeps few of them: neither bound holds. */
  readonly patient?: true;
}

/** Where one part of the table hands in its writes, and takes back those that still wait. */
export interface WriteLane {
  take(write: PlayerWrite): void;
  /** Drops what waits of `player`, or of everyone, without a word: they left, or the scene is gone. */
  forget(player?: string): void;
}

interface Waiting {
  readonly lane: WriteLane;
  readonly asked: PlayerWrite;
  readonly until: number;
}

/**
 * Players' writes of the shared scene, held back while a gesture has an undo step open (the GM's drag, any
 * player's, a finger's on the player window, a slider): written then, one would join that step, and go with it
 * when it is undone or called off. They are written the moment the step has closed, in the order they came
 * whoever sent them and whatever they are, each a step of its own. One queue for the scene, which the GM's own rests
 * wait in too (`afterOpenStep`), so nothing overtakes what waits.
 */
export class WaitingWrites {
  private readonly queue: Waiting[] = [];
  private timer: number | undefined;
  private stopHearing: (() => void) | null = null;
  /** Where the GM's own writes wait (`afterOpenStep`). */
  private readonly own = this.lane();
  private readonly leave: () => void;

  constructor(private readonly store: HistoryHost, private readonly timers: Timers) {
    this.leave = queueOfOpenStep(store, (write) => this.own.take({ from: '', write, patient: true }));
  }

  /**
   * Ends the queue, whose timers run nothing any more: players' writes that wait are dropped, and the GM's own wait for
   * the open step without it, in their order, so that a rest never hangs on a table that is over.
   */
  stop(): void {
    this.leave();
    const own = this.queue.filter((waiting) => waiting.lane === this.own);
    this.queue.splice(0);
    this.rest();
    for (const { asked } of own) afterOpenStep(this.store, () => asked.write());
  }

  lane(): WriteLane {
    const lane: WriteLane = { take: (asked) => this.take(lane, asked), forget: (player) => this.forget(lane, player) };
    return lane;
  }

  private take(lane: WriteLane, asked: PlayerWrite): void {
    if (this.queue.length === 0 && !isHistoryTransactionOpen(this.store)) return asked.write();
    if (asked.patient !== true && this.queue.filter((waiting) => waiting.asked.patient !== true && waiting.asked.from === asked.from).length >= MAX_WAITING_WRITES) return asked.missed?.();
    this.queue.push({ lane, asked, until: asked.patient === true ? Number.POSITIVE_INFINITY : this.timers.now() + WRITE_WAIT_MS });
    this.stopHearing ??= onHistoryTransactionClosed(this.store, () => this.schedule());
  }

  private forget(lane: WriteLane, player: string | undefined): void {
    const kept = this.queue.filter((waiting) => waiting.lane !== lane || (player !== undefined && waiting.asked.from !== player));
    this.queue.splice(0, this.queue.length, ...kept);
    this.rest();
  }

  /** Writes what waits once the gesture that closed its step has finished: it lets go of its tokens after that. */
  private schedule(): void {
    this.timer ??= this.timers.setTimer(() => {
      this.timer = undefined;
      this.flush();
    }, 0);
  }

  private flush(): void {
    try {
      while (!isHistoryTransactionOpen(this.store)) {
        const next = this.queue.shift();
        if (next === undefined) break;
        if (this.timers.now() > next.until) next.asked.missed?.();
        else next.asked.write();
      }
    } finally {
      // A write that failed holds up none behind it
      if (this.queue.length > 0 && !isHistoryTransactionOpen(this.store)) this.schedule();
      this.rest();
    }
  }

  /** Nothing waits any more: neither does the clock run nor is the history heard. */
  private rest(): void {
    if (this.queue.length > 0) return;
    if (this.timer !== undefined) this.timers.clearTimer(this.timer);
    this.timer = undefined;
    this.stopHearing?.();
    this.stopHearing = null;
  }
}
