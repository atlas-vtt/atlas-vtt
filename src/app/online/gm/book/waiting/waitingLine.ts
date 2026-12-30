import type { HandedWrite, StampName, WriteOutcome } from '../../../protocol/index.ts';
import type { BookAnswer } from '../../savedBooks/bookRoutes.ts';
import { BOOK_WRITE_MS } from '../campaignBookSource.ts';
import type { WaitingEditsPorts } from './WaitingEdits.ts';
import { nextWait } from './retry.ts';

const stamp = ({ by, n }: StampName): string => `${by}:${n}`;

/** One player's writes. Only a failure waits for settlement before the next write, since the book remembers one outcome per device. */
export class WaitingLine {
  last = 0;
  private readonly failed = new Set<string>();
  private readonly queue: HandedWrite[] = [];
  private readonly pending: { seq: number; outcome: WriteOutcome }[] = [];
  private writing = false;
  private finishWrite: (() => void) | null = null;
  private onDisk = 0;
  private retry: number | null = null;
  private save: number | null = null;
  private wait = 0;
  private settling: Promise<void> | null = null;
  private state: 'on' | 'ending' | 'over' = 'on';

  constructor(private readonly ports: WaitingEditsPorts, private readonly player: string, private readonly answered: (got: BookAnswer) => void) {}

  add(writes: readonly HandedWrite[], last: number): void {
    const next = writes.filter(({ seq }) => seq > this.last);
    this.last = Math.max(last, this.last);
    if (!next.length) return;
    this.queue.push(...next);
    this.make();
  }

  unwritten(): boolean {
    return this.writing || (this.pending.at(-1)?.seq ?? 0) > this.onDisk;
  }

  end(): Promise<void> | undefined {
    this.state = 'ending';
    this.cancelTimers();
    if (!this.writing && !this.pending.length) return undefined;
    return this.finish();
  }

  private async finish(): Promise<void> {
    if (this.writing) await new Promise<void>((resolve) => { this.finishWrite = resolve; });
    if (this.settling) await this.settling;
    await this.flush();
  }

  stop(): void {
    this.state = 'over';
    this.cancelTimers();
  }

  private cancelTimers(): void {
    if (this.retry !== null) this.ports.clearTimer(this.retry);
    if (this.save !== null) this.ports.clearTimer(this.save);
    this.retry = this.save = null;
  }

  private blocked(): boolean {
    return (this.pending.at(-1)?.outcome ?? 'taken') !== 'taken';
  }

  private make(): void {
    if (this.state !== 'on' || this.writing || this.retry !== null || this.blocked() || !this.ports.isPlayer(this.player)) return;
    const write = this.queue[0];
    if (!write) return;
    // The relay settles these with the first failure, including any still on their way here.
    if (write.needs?.some((need) => this.failed.has(stamp(need)))) {
      this.failed.add(stamp(write.edit));
      this.next();
      return;
    }
    // A list begun anew brings a write again that this Atlas did not make. The book remembers only the last write of each device, and would answer this one as taken.
    if (this.failed.has(stamp(write.edit))) {
      this.settled(write, 'both');
      return;
    }
    this.writing = true;
    this.ports.write(this.player, write.edit, (outcome) => {
      this.writing = false;
      this.finishWrite?.();
      this.finishWrite = null;
      if (this.state === 'over' || !this.ports.isPlayer(this.player)) return;
      if (this.state === 'ending') {
        if (outcome !== 'later') this.pending.push({ seq: write.seq, outcome });
        return;
      }
      if (outcome === 'later') {
        this.retry = this.ports.setTimer(() => {
          this.retry = null;
          this.make();
        }, BOOK_WRITE_MS);
        return;
      }
      this.settled(write, outcome);
    });
  }

  private settled(write: HandedWrite, outcome: WriteOutcome): void {
    this.pending.push({ seq: write.seq, outcome });
    if (outcome !== 'taken') {
      this.failed.add(stamp(write.edit));
      if (!this.wait) void this.flush();
    } else this.schedule();
    this.next();
  }

  private next(): void {
    this.queue.shift();
    // BookWriter finishes updating the character after answering the page.
    queueMicrotask(() => this.make());
  }

  private schedule(): void {
    if (this.save === null && !this.settling && this.state === 'on') this.save = this.ports.setTimer(() => void this.flush(), this.wait || BOOK_WRITE_MS);
  }

  private flush(): Promise<void> {
    if (this.save !== null) this.ports.clearTimer(this.save);
    this.save = null;
    if (this.settling) return this.settling;
    if (this.state === 'over' || !this.pending.length || !this.ports.isPlayer(this.player)) return Promise.resolve();
    const batch = this.pending.slice();
    this.settling = this.settle(batch).finally(() => {
      this.settling = null;
      if (this.state !== 'on') return;
      if (!this.wait && this.blocked()) void this.flush();
      else if (this.pending.length) this.schedule();
      this.make();
    });
    return this.settling;
  }

  private async settle(batch: readonly { seq: number; outcome: WriteOutcome }[]): Promise<void> {
    try {
      await this.ports.written(this.player);
    } catch {
      this.wait = nextWait(this.wait);
      return;
    }
    if (this.state === 'over' || !this.ports.isPlayer(this.player)) return;
    this.onDisk = batch.at(-1)!.seq;
    const got = await this.ports.settle(this.player, batch);
    this.wait = got === 'later' ? nextWait(this.wait) : 0;
    if (got === 'later') return;
    if (got === 'taken') this.pending.splice(0, batch.length);
    this.answered(got);
  }
}
