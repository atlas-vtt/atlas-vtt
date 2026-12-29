import { parseSettleWaiting, type CollectedWaiting, type HandedWrite, type PushedWrites, type SettleWaitingRequest } from '../../../../src/app/online/protocol/index.ts';
import type { BookSource } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { isEmptyBook, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';

/** What the relay keeps beside one player's saved book: writes no GM was handed yet, those handed and not settled, and what became of the settled ones. */
interface Kept {
  open: HandedWrite[];
  handed: HandedWrite[];
  settled: SettleWaitingRequest['settled'][number][];
  last: number;
}

/** A request to the relay as Obsidian makes it. */
interface Asked {
  readonly url: string;
  readonly method?: string;
  readonly body?: string | ArrayBuffer;
}

/**
 * The relay's routes for what waits beside saved books (`waitingRequests.ts`), by its rules: a collect hands over all
 * that waits of each player it names, what was handed before first, and marks it handed; a settling takes only
 * handed writes and passes over every other place. `perCollect` players at most are named in one answer, then `more`.
 */
export class WaitingRelay {
  readonly players = new Map<string, Kept>();
  perCollect = Number.POSITIVE_INFINITY;
  /** Where set, every request is answered with it: a relay from before these routes, or one whose table is over. */
  status: number | null = null;
  /** The requests made, in order: `collect`, or `settle <player> <seq>:<outcome> …`. */
  readonly asked: string[] = [];
  /** Called after each request was taken in, and before a settling is (`settle-before`). */
  step: (name: string) => void = () => undefined;

  /** A page saved these writes for `player`. */
  put(player: string, writes: readonly HandedWrite[]): void {
    const kept = this.kept(player);
    kept.open.push(...writes);
    kept.last = writes.at(-1)?.seq ?? kept.last;
  }

  push(player: string, writes: readonly HandedWrite[]): PushedWrites {
    const kept = this.kept(player);
    const after = kept.last;
    kept.handed.push(...writes);
    kept.last = writes.at(-1)?.seq ?? after;
    return { player, after, writes };
  }

  /** What became of each write of `player` the GM's Atlas settled, by place. */
  settledOf(player: string): Record<number, string> {
    return Object.fromEntries(this.kept(player).settled.map(({ seq, outcome }) => [seq, outcome]));
  }

  /** Whether anything still waits to be settled. */
  waits(): boolean {
    return [...this.players.values()].some(({ open, handed }) => open.length + handed.length > 0);
  }

  /** The relay as it stands now, apart from this one. */
  copy(): WaitingRelay {
    const copy = new WaitingRelay();
    for (const [player, { open, handed, settled, last }] of this.players) copy.players.set(player, { open: [...open], handed: [...handed], settled: [...settled], last });
    copy.perCollect = this.perCollect;
    return copy;
  }

  /** The answer to a request to its routes; null for any other. */
  answer(request: Asked): { status: number; json: unknown } | null {
    const route = /\/waiting\/(collect|settle)$/.exec(request.url)?.[1];
    if (route === undefined || request.method !== 'POST') return null;
    if (this.status !== null) return { status: this.status, json: null };
    if (route === 'collect') {
      this.asked.push('collect');
      const answer = this.collect();
      this.step('collect');
      return { status: 200, json: answer };
    }
    const body = parseSettleWaiting(JSON.parse(typeof request.body === 'string' ? request.body : '{}'));
    if (!body) return { status: 400, json: null };
    this.asked.push(`settle ${body.player} ${body.settled.map(({ seq, outcome }) => `${seq}:${outcome}`).join(' ')}`);
    this.step('settle-before');
    const kept = this.kept(body.player);
    const failed: HandedWrite['edit'][] = [];
    for (const told of body.settled) {
      const place = kept.handed.findIndex(({ seq }) => seq === told.seq);
      if (place < 0) continue;
      const [write] = kept.handed.splice(place, 1);
      if (write && told.outcome !== 'taken') failed.push(write.edit);
      kept.settled.push(told);
    }
    for (const write of [...kept.handed, ...kept.open].sort((a, b) => a.seq - b.seq)) {
      if (!write.needs?.some(({ by, n }) => failed.some((edit) => edit.by === by && edit.n === n))) continue;
      failed.push(write.edit);
      kept.handed = kept.handed.filter((item) => item !== write);
      kept.open = kept.open.filter((item) => item !== write);
      kept.settled.push({ seq: write.seq, outcome: 'both' });
    }
    this.step('settle');
    return { status: 204, json: null };
  }

  private collect(): CollectedWaiting {
    let count = 0;
    const players = [...this.players].flatMap(([player, kept]) => {
      if (kept.open.length + kept.handed.length && ++count > this.perCollect) return [];
      kept.handed.push(...kept.open.splice(0));
      kept.handed.sort((a, b) => a.seq - b.seq);
      return [{ player, last: kept.last, writes: [...kept.handed] }];
    });
    return { players, ...(count > this.perCollect && { more: true as const }) };
  }

  private kept(player: string): Kept {
    let kept = this.players.get(player);
    if (kept === undefined) {
      kept = { open: [], handed: [], settled: [], last: 0 };
      this.players.set(player, kept);
    }
    return kept;
  }
}

/** The books as a campaign's file keeps them: a change waits in memory until it is written down, and `disk` holds only what was; `step` hears each book handed over and each time the disk changed. */
export function filedBooks(disk: Map<string, StoredBook>, step: (name: string) => void = () => undefined): BookSource {
  const pending = new Map<string, StoredBook>();
  const flush = (): void => {
    if (pending.size === 0) return;
    for (const [characterId, book] of pending) {
      if (isEmptyBook(book)) disk.delete(characterId);
      else disk.set(characterId, book);
    }
    pending.clear();
    step('disk');
  };
  return {
    read: (characterId) => pending.get(characterId) ?? disk.get(characterId),
    write: (characterId, book) => {
      pending.set(characterId, book);
      step(`wrote ${characterId}`);
      return true;
    },
    flush,
    written: () => Promise.resolve(flush()),
  };
}
