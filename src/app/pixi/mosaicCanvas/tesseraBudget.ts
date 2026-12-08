/**
 * The graphics memory and the upload time of a frame that the tessera texture caches of one view share: its
 * map, its roof, its floor ghost and the levels below each have a cache of their own (`TesseraTextureCache`),
 * and the map the user looks at is served first. Beyond the budget, the least recently used textures that
 * nothing pins go, those of the other maps before those of the main one.
 */
import { UPDATE_PRIORITY, type Ticker } from 'pixi.js';
import { UploadPacer } from './uploadPacer';

/** `main`: the map the user looks at, whose tesserae upload first and are evicted last. `aside`: every other map of the view. */
export type TesseraBudgetRank = 'main' | 'aside';

/** A cache's part in the budget. */
export interface TesseraBudgetMember {
  readonly rank: TesseraBudgetRank;
  /** Bytes the member's textures take. */
  bytes(): number;
  /** The member's textures that nothing pins, with when each was last used (`TesseraBudget.stamp`). */
  evictable(): Iterable<{ key: string; used: number }>;
  delete(key: string): void;
  /** Keys whose textures wait for their upload, in the order they should go. */
  waiting(): string[];
  /** Uploads one texture; never throws. */
  upload(key: string): void;
  /** Whether everything the member holds may upload in this frame (nothing of it is drawn meanwhile). */
  uploadAtOnce(): boolean;
  /** Called after a frame's uploads with the member's keys that went. */
  uploaded(keys: string[]): void;
}

export interface TesseraBudgetOptions {
  ticker: Ticker;
  /** Graphics memory the members' textures may take together, beyond the pinned ones. */
  budgetBytes: number;
  pacer?: UploadPacer;
}

const RANK_ORDER: Record<TesseraBudgetRank, number> = { main: 0, aside: 1 };

export class TesseraBudget {
  private readonly members = new Set<TesseraBudgetMember>();
  private readonly pacer: UploadPacer;
  private clock = 0;

  constructor(private readonly options: TesseraBudgetOptions) {
    this.pacer = options.pacer ?? new UploadPacer();
  }

  /** Bytes all members' textures take. */
  get bytes(): number {
    let total = 0;
    for (const member of this.members) total += member.bytes();
    return total;
  }

  /** A new moment of use: later uses get higher stamps. */
  stamp(): number {
    return ++this.clock;
  }

  /** Lets `member` share the budget; returns the function that takes it out. */
  join(member: TesseraBudgetMember): () => void {
    if (this.members.size === 0) this.options.ticker.add(this.upload, undefined, UPDATE_PRIORITY.NORMAL);
    this.members.add(member);
    return (): void => {
      if (!this.members.delete(member)) return;
      if (this.members.size === 0) this.options.ticker.remove(this.upload);
    };
  }

  /** Deletes what the budget no longer holds, never `spare` of `owner` (the texture just added). */
  evict(owner?: TesseraBudgetMember, spare?: string): void {
    let total = this.bytes;
    if (total <= this.options.budgetBytes) return;
    const candidates: Array<{ member: TesseraBudgetMember; key: string; used: number }> = [];
    for (const member of this.members) {
      for (const { key, used } of member.evictable()) if (member !== owner || key !== spare) candidates.push({ member, key, used });
    }
    candidates.sort((a, b) => RANK_ORDER[b.member.rank] - RANK_ORDER[a.member.rank] || a.used - b.used);
    for (const { member, key } of candidates) {
      if (total <= this.options.budgetBytes) return;
      const before = member.bytes();
      member.delete(key);
      total -= before - member.bytes();
    }
  }

  private readonly upload = (): void => {
    const queue: Array<{ member: TesseraBudgetMember; key: string }> = [];
    const done = new Map<TesseraBudgetMember, string[]>();
    for (const member of [...this.members].sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank])) {
      const waiting = member.waiting();
      if (waiting.length === 0) continue;
      done.set(member, []);
      if (!member.uploadAtOnce()) {
        for (const key of waiting) queue.push({ member, key });
        continue;
      }
      for (const key of waiting) member.upload(key);
      done.set(member, waiting);
    }
    for (const { member, key } of this.pacer.run(queue, item => item.member.upload(item.key))) done.get(member)!.push(key);
    for (const [member, keys] of done) member.uploaded(keys);
  };
}
