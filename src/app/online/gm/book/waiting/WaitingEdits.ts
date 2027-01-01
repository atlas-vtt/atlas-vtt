import type { HandedWrite, PushedWrites, SettleWaitingRequest, TakenOutcome } from '../../../protocol/index.ts';
import type { Timers } from '../../companionTimers.ts';
import type { BookAnswer } from '../../savedBooks/bookRoutes.ts';
import type { CollectAnswer } from '../../savedBooks/waitingRoutes.ts';
import { WaitingLine } from './waitingLine.ts';
import { nextWait, WAITING_AGAIN_MS } from './retry.ts';

export { WAITING_AGAIN_MS };

export interface WaitingEditsPorts extends Timers {
  isPlayer(player: string): boolean;
  whenReady(run: () => void): void;
  write(player: string, edit: HandedWrite['edit'], done: (outcome: TakenOutcome) => void): void;
  written(player: string): Promise<void>;
  collect(): Promise<CollectAnswer>;
  settle(player: string, settled: SettleWaitingRequest['settled']): Promise<BookAnswer>;
}

/** A push can pass a collect on its way back. Only the places after the last already handed to a player's line are new. */
export class WaitingEdits {
  private readonly lines = new Map<string, WaitingLine>();
  private state: 'idle' | 'unavailable' | 'collecting' | 'ending' | 'over' = 'idle';
  private again = false;
  private more = false;
  private timer: number | null = null;
  private wait = WAITING_AGAIN_MS;

  constructor(private readonly ports: WaitingEditsPorts) {}

  ask(pushed?: PushedWrites): void {
    if (this.state === 'ending' || this.state === 'over') return;
    if (pushed && this.state !== 'unavailable') {
      const line = this.lines.get(pushed.player);
      if (line && line.last === pushed.after) {
        line.add(pushed.writes, pushed.writes.at(-1)?.seq ?? pushed.after);
        return;
      }
    }
    if (this.state === 'collecting') {
      this.again = true;
      return;
    }
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
    this.state = 'collecting';
    this.ports.whenReady(() => void this.collect());
  }

  unwritten(player: string): boolean {
    return this.lines.get(player)?.unwritten() ?? false;
  }

  /** No more writes. Settle what can be written before the table ends. */
  end(): Promise<void> | undefined {
    if (this.state === 'over') return undefined;
    this.state = 'ending';
    const writes = [...this.lines.values()].flatMap((line) => line.end() ?? []);
    return writes.length ? Promise.all(writes).then(() => undefined) : undefined;
  }

  stop(): void {
    this.state = 'over';
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    for (const line of this.lines.values()) line.stop();
  }

  private async collect(): Promise<void> {
    if (this.state !== 'collecting') return;
    const answer = await this.ports.collect();
    if (this.state !== 'collecting') return;
    if (answer === 'never') return this.stop();
    if (answer === 'unavailable') {
      this.state = 'unavailable';
      this.more = this.again = false;
      this.wait = WAITING_AGAIN_MS;
      return;
    }
    this.state = 'idle';
    if (answer !== 'later') {
      this.wait = WAITING_AGAIN_MS;
      this.more = answer.more === true;
      for (const { player, last, writes } of answer.players) {
        if (!this.ports.isPlayer(player)) continue;
        const line = this.lines.get(player) ?? new WaitingLine(this.ports, player, (got) => {
          if (got === 'never') this.stop();
          else if (this.more) this.ask();
        });
        this.lines.set(player, line);
        line.add(writes, last);
      }
    }
    if (this.again) {
      this.again = false;
      this.ask();
    } else if (answer === 'later' || this.more) {
      this.timer = this.ports.setTimer(() => this.ask(), this.wait);
      this.wait = nextWait(this.wait);
    }
  }
}
