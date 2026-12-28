import type { SettledWrite, WaitingWrite } from '../../../../src/app/online/protocol/index.ts';
import type { BookSource } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { isEmptyBook, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';

/** What the relay keeps beside one player's saved book: writes no GM was handed yet, those handed and not settled, and what became of the settled ones. */
interface Kept {
  open: WaitingWrite[];
  handed: WaitingWrite[];
  settled: SettledWrite[];
  /** The highest `at` it was told with a settling or a saved book. */
  at: number;
}

/** A request to the relay as Obsidian makes it. */
interface Asked {
  readonly url: string;
  readonly method?: string;
  readonly body?: string | ArrayBuffer;
}

/**
 * The relay's routes for what waits beside saved books (`waitingEdits.ts`), by its rules: a collect hands over all
 * that waits of each player it names, what was handed before first, and marks it handed; a settling takes only
 * handed writes and passes over every other id. `perCollect` players at most are named in one answer, then `more`.
 */
export class WaitingRelay {
  readonly players = new Map<string, Kept>();
  perCollect = Number.POSITIVE_INFINITY;
  /** Where set, every request is answered with it: a relay from before these routes, or one whose table is over. */
  status: number | null = null;
  /** The requests made, in order: `collect`, or `settle <player> <id>:<outcome> …`. */
  readonly asked: string[] = [];
  /** Called after each request was taken in, and before a settling is (`settle-before`). */
  step: (name: string) => void = () => undefined;

  /** A page saved these writes for `player`. */
  put(player: string, writes: readonly WaitingWrite[]): void {
    this.kept(player).open.push(...writes);
  }

  /** What became of each write of `player` the GM's Atlas settled, by id. */
  settledOf(player: string): Record<number, string> {
    return Object.fromEntries(this.kept(player).settled.map(({ id, outcome }) => [id, outcome]));
  }

  /** Whether anything still waits to be settled. */
  waits(): boolean {
    return [...this.players.values()].some(({ open, handed }) => open.length + handed.length > 0);
  }

  /** The relay as it stands now, apart from this one. */
  copy(): WaitingRelay {
    const copy = new WaitingRelay();
    for (const [player, { open, handed, settled, at }] of this.players) copy.players.set(player, { open: [...open], handed: [...handed], settled: [...settled], at });
    copy.perCollect = this.perCollect;
    return copy;
  }

  /** The answer to a request to its routes; null for any other. */
  answer(request: Asked): { status: number; json: unknown } | null {
    const route = /\/waiting\/(collect|settle)$/.exec(request.url)?.[1];
    if (route === undefined || request.method !== 'POST') return null;
    if (this.status !== null) return { status: this.status, json: null };
    const body = JSON.parse(typeof request.body === 'string' ? request.body : '{}') as { player?: string; at?: number; settled?: Pick<SettledWrite, 'id' | 'outcome'>[] };
    if (route === 'collect') {
      this.asked.push('collect');
      const answer = this.collect();
      this.step('collect');
      return { status: 200, json: answer };
    }
    this.asked.push(`settle ${body.player} ${(body.settled ?? []).map(({ id, outcome }) => `${id}:${outcome}`).join(' ')}`);
    this.step('settle-before');
    const kept = this.kept(body.player ?? '');
    const at = body.at ?? Number.NaN;
    for (const told of body.settled ?? []) {
      const place = kept.handed.findIndex(({ id }) => id === told.id);
      if (place < 0) continue;
      kept.handed.splice(place, 1);
      kept.settled.push({ ...told, at });
      kept.at = Math.max(kept.at, at);
    }
    // One that needs a write not taken goes with it, handed or not.
    const failed = new Set(kept.settled.filter(({ outcome }) => outcome !== 'taken').map(({ id }) => id));
    for (const list of [kept.handed, kept.open]) {
      for (const write of [...list]) {
        if (!(write.needs ?? []).some((need) => failed.has(need))) continue;
        failed.add(write.id);
        list.splice(list.indexOf(write), 1);
        kept.settled.push({ id: write.id, outcome: 'both', at });
      }
    }
    this.step('settle');
    return { status: 204, json: null };
  }

  private collect(): { players: { player: string; writes: WaitingWrite[] }[]; at: Record<string, number>; more?: true } {
    const waiting = [...this.players].filter(([, { open, handed }]) => open.length + handed.length > 0);
    const named = waiting.slice(0, this.perCollect).map(([player, kept]) => {
      kept.handed.push(...kept.open.splice(0));
      return { player, writes: [...kept.handed] };
    });
    const at = Object.fromEntries([...this.players].filter(([, kept]) => kept.at > 0).map(([player, kept]) => [player, kept.at]));
    return { players: named, at, ...(waiting.length > named.length && { more: true as const }) };
  }

  private kept(player: string): Kept {
    let kept = this.players.get(player);
    if (kept === undefined) {
      kept = { open: [], handed: [], settled: [], at: 0 };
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
