import type { SettledWrite, TakenOutcome, WaitingWrite } from '../../../protocol/index.ts';
import type { Timers } from '../../companionTimers.ts';
import type { BookAnswer } from '../../savedBooks/bookRoutes.ts';
import type { CollectAnswer } from '../../savedBooks/waitingRoutes.ts';

/** How long after a write that could not be made yet, or a request that failed, what waits is collected again; twice as long each time in a row, up to `WAITING_AGAIN_MAX_MS`. */
export const WAITING_AGAIN_MS = 2_000;
export const WAITING_AGAIN_MAX_MS = 60_000;

export interface WaitingEditsPorts extends Timers {
  /** Whether `player` is one of the campaign's players, at the table or not. */
  isPlayer(player: string): boolean;
  /** Calls `run` once what writes are checked against is read. */
  whenReady(run: () => void): void;
  /** Makes a write that waited for `player` as one of theirs; `done` hears what became of it. */
  write(player: string, edit: WaitingWrite['edit'], done: (outcome: TakenOutcome) => void): void;
  /** Settles once everything written is on disk. */
  written(): Promise<void>;
  collect(): Promise<CollectAnswer>;
  settle(player: string, settled: readonly SettledWrite[]): Promise<BookAnswer>;
  /** Writes over the socket are held no longer, but those of `held` players. */
  released(): void;
}

/**
 * What players changed in their saved books while no table was open, collected from the table server at its word
 * and made as theirs, also where they are not at the table. A player's writes are made one after the other, and the
 * server is told what became of them once that is on disk: one that was not made is told before the next is made,
 * since a book remembers only the last write of each device. A write that cannot be made yet ends that player's
 * turn, and all is collected again a moment later. One round at a time; while one runs, writes over the socket wait,
 * so none passes a write the same device made before it. What is stopped half way is told nothing: the server hands
 * it again, and the book's memory answers what was made.
 */
export class WaitingEdits {
  private state: 'idle' | 'busy' | 'over' = 'idle';
  /** The server spoke while a round ran: one more follows it. */
  private again = false;
  private timer: number | null = null;
  private wait = WAITING_AGAIN_MS;
  /** Players with a write not made that is on disk and the server was not told of: nothing more of theirs is made until it is. */
  private readonly untold = new Set<string>();

  constructor(private readonly ports: WaitingEditsPorts) {}

  /** The server may hold something: it is collected, once what writes are checked against is read. */
  ask(): void {
    if (this.state === 'busy') this.again = true;
    if (this.state !== 'idle') return;
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
    this.state = 'busy';
    this.ports.whenReady(() => void this.round());
  }

  /** Whether writes of `player` over the socket wait: what waited on the server is made first. */
  held(player: string): boolean {
    return this.state === 'busy' || (this.state === 'idle' && this.untold.has(player));
  }

  /** Nothing more is collected, made or told for this table. */
  stop(): void {
    this.state = 'over';
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
  }

  /** The server keeps nothing for this table (one from before it, or a table that is over there): nothing more is collected, and nothing is held. */
  private end(): void {
    if (this.state === 'over') return;
    this.stop();
    this.ports.released();
  }

  private async round(): Promise<void> {
    let whole = true;
    try {
      for (let more = true; more && whole && this.state === 'busy';) {
        const answer = await this.ports.collect();
        if (this.state !== 'busy') return;
        if (answer === 'never') return this.end();
        if (answer === 'later') whole = false;
        else {
          more = answer.more === true;
          // Nothing of theirs is handed any more: nothing is left to tell.
          if (!more) for (const player of [...this.untold]) if (!answer.players.some((handed) => handed.player === player)) this.untold.delete(player);
          for (const { player, writes } of answer.players) whole = (await this.make(player, writes)) && whole;
        }
      }
    } catch (error) {
      console.error('[Atlas] Collecting what players changed between sessions failed:', error);
      whole = false;
    } finally {
      if (this.state === 'busy') this.after(whole);
    }
  }

  /** Makes a player's writes in their order, and tells the server what became of them once that is on disk; true where it was told of every one. */
  private async make(player: string, writes: readonly WaitingWrite[]): Promise<boolean> {
    const told: SettledWrite[] = [];
    for (const { id, edit } of writes) {
      if (!this.goesOn(player)) return false;
      const outcome = await new Promise<TakenOutcome>((done) => this.ports.write(player, edit, done));
      if (outcome === 'later') {
        if (told.length > 0) await this.settle(player, told);
        return false;
      }
      told.push({ id, outcome });
      // A crash after the next write would else leave this one taken.
      if (outcome !== 'taken' && !(await this.settle(player, told.splice(0)))) return false;
    }
    return told.length === 0 || this.settle(player, told);
  }

  private async settle(player: string, settled: readonly SettledWrite[]): Promise<boolean> {
    if (settled.some(({ outcome }) => outcome !== 'taken')) this.untold.add(player);
    await this.ports.written();
    if (!this.goesOn(player)) return false;
    const answer = await this.ports.settle(player, settled);
    if (answer === 'never') this.end();
    if (answer !== 'taken') return false;
    this.untold.delete(player);
    return true;
  }

  /** Whether the round goes on for `player`: the table runs, and they are still one of the campaign's players. */
  private goesOn(player: string): boolean {
    return this.state === 'busy' && this.ports.isPlayer(player);
  }

  private after(whole: boolean): void {
    this.state = 'idle';
    if (whole) this.wait = WAITING_AGAIN_MS;
    if (this.again) {
      this.again = false;
      this.ask();
    } else if (!whole) {
      this.timer = this.ports.setTimer(() => this.ask(), this.wait);
      this.wait = Math.min(this.wait * 2, WAITING_AGAIN_MAX_MS);
    }
    if (this.state === 'idle') this.ports.released();
  }
}
