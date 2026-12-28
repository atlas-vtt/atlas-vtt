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
  /** A new number of how new `player`'s book is (`ToldCount.next`): every book of theirs sent or saved from now on holds what was made so far. */
  at(player: string): number;
  /** The server was told `at` of `player` before: what is told of their book from now on goes above it; true where it would not have (`ToldCount.above`). */
  above(player: string, at: number): boolean;
  /** The page of `player` is to have their whole book, which is newer than the last. */
  sendAnew(player: string): void;
  /** While `held`, the page of `player` is told nothing of their book but what became of its own writes: what it heard then would hold writes of the server's it cannot tell from those still to come. */
  hold(player: string, held: boolean): void;
  /** Settles once everything written is on disk. */
  written(): Promise<void>;
  collect(): Promise<CollectAnswer>;
  settle(player: string, at: number, settled: readonly Pick<SettledWrite, 'id' | 'outcome'>[]): Promise<BookAnswer>;
}

/**
 * What players changed in their saved books while no table was open, collected from the table server at its word
 * and made as theirs, also where they are not at the table. A player's writes are made one after the other, and the
 * server is told what became of them once that is on disk: one that was not made is told before the next is made,
 * since a book remembers only the last write of each device. A write that cannot be made yet ends that player's
 * turn, and all is collected again a moment later. One round at a time. What is stopped half way is told nothing: the
 * server hands it again, and the book's memory answers what was made.
 */
export class WaitingEdits {
  private state: 'idle' | 'busy' | 'never' | 'over' = 'idle';
  /** The server spoke while a round ran: one more follows it. */
  private again = false;
  private timer: number | null = null;
  private wait = WAITING_AGAIN_MS;
  /** A failed save or an unanswered settlement keeps this player's book back across rounds. */
  private readonly unsettled = new Set<string>();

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

  /**
   * Nothing more is collected, made or told for this table: it is stopped, or the server keeps nothing for it (one from
   * before it, or a table that is over there). A player whose writes wait to be settled stays held, so their book with
   * those in it is neither sent nor saved as the table ends: the server hands the writes out again at the next.
   */
  stop(): void {
    this.state = 'over';
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
  }

  private async round(): Promise<void> {
    let whole = true;
    try {
      for (let more = true; more && whole && this.state === 'busy';) {
        const answer = await this.ports.collect();
        if (this.state !== 'busy') return;
        if (answer === 'never') this.state = 'never';
        else if (answer === 'later') whole = false;
        else {
          more = answer.more === true;
          const isMaking = new Set(answer.players.map(({ player }) => player));
          for (const [player, at] of Object.entries(answer.at)) {
            if (this.ports.above(player, at) && !isMaking.has(player) && !this.unsettled.has(player)) this.ports.sendAnew(player);
          }
          // If only the reply was lost, the player is missing from the next complete collect.
          if (!more) {
            for (const player of this.unsettled) if (!isMaking.has(player)) this.release(player);
          }
          for (const { player, writes } of answer.players) whole = (await this.making(player, writes)) && whole;
        }
      }
    } catch (error) {
      console.error('[Atlas] Collecting what players changed between sessions failed:', error);
      whole = false;
    } finally {
      if (this.state === 'never') for (const player of this.unsettled) this.release(player);
      if (this.state === 'busy') this.after(whole);
    }
  }

  /** Makes a player's writes (`make`), their page told nothing of their book meanwhile, and then their whole book. */
  private async making(player: string, writes: readonly WaitingWrite[]): Promise<boolean> {
    if (!this.goesOn(player)) return false;
    this.ports.hold(player, true);
    try {
      return await this.make(player, writes);
    } finally {
      if (!this.unsettled.has(player)) this.release(player);
    }
  }

  private release(player: string): void {
    this.unsettled.delete(player);
    this.ports.hold(player, false);
    // Even if the relay stopped taking settlements, the page still needs the changes held back.
    if (this.state !== 'over' && this.ports.isPlayer(player)) this.ports.sendAnew(player);
  }

  /** Makes a player's writes in their order, and tells the server what became of them once that is on disk; true where it was told of every one. */
  private async make(player: string, writes: readonly WaitingWrite[]): Promise<boolean> {
    const told: Pick<SettledWrite, 'id' | 'outcome'>[] = [];
    const failed = new Set<number>();
    for (const { id, edit, needs = [] } of writes) {
      if (!this.goesOn(player)) return false;
      // The server settles it with the one it needs.
      if (needs.some((need) => failed.has(need))) {
        failed.add(id);
        continue;
      }
      const outcome = await new Promise<TakenOutcome>((done) => this.ports.write(player, edit, done));
      if (outcome === 'later') {
        if (told.length > 0) await this.settle(player, told);
        return false;
      }
      if (outcome !== 'taken') failed.add(id);
      told.push({ id, outcome });
      // A crash after the next write would else leave this one taken.
      if (outcome !== 'taken' && !(await this.settle(player, told.splice(0)))) return false;
    }
    return told.length === 0 || this.settle(player, told);
  }

  /** Tells the server what became of writes once that is on disk, with a number every book that holds it has from then on. */
  private async settle(player: string, settled: readonly Pick<SettledWrite, 'id' | 'outcome'>[]): Promise<boolean> {
    if (!this.goesOn(player)) return false;
    this.unsettled.add(player);
    await this.ports.written();
    if (!this.goesOn(player)) return false;
    const answer = await this.ports.settle(player, this.ports.at(player), settled);
    if (answer === 'taken') this.unsettled.delete(player);
    if (answer === 'never' && this.state === 'busy') this.state = 'never';
    return answer === 'taken';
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
  }
}
