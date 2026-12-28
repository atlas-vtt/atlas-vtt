import { isRecord, PLAYER_ID_PATTERN, TABLE_CODE_PATTERN } from '../../protocol/index.ts';
import { companionTimers, every, type Timers } from '../companionTimers.ts';
import type { Http } from '../../../account/http.ts';
import { obsidianHttp } from '../../../account/obsidianHttp.ts';
import { RELAY_ORIGIN } from '../servers.ts';
import { BookRoutes, type BookAccount } from './bookRoutes.ts';

/** A deletion of saved books the server has not taken yet: of one player's book at a table's code, or of every book there. `account`: who asked for it; none where nobody was known to be signed in then. */
export interface BookDelete {
  readonly code: string;
  readonly player?: string;
  readonly account?: string;
}

/** How often deletions the server has not taken are asked for again. */
export const DELETE_AGAIN_MS = 10 * 60_000;
/** The most deletions kept; the oldest go first. */
const MAX_DELETES = 200;

/** The deletions this device's data keeps, each field checked. */
export function readBookDeletes(value: unknown): BookDelete[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): BookDelete[] => {
    if (!isRecord(entry) || typeof entry.code !== 'string' || !TABLE_CODE_PATTERN.test(entry.code) || (entry.account !== undefined && typeof entry.account !== 'string')) return [];
    if (entry.player !== undefined && (typeof entry.player !== 'string' || !PLAYER_ID_PATTERN.test(entry.player))) return [];
    return [{ code: entry.code, ...(typeof entry.player === 'string' && { player: entry.player }), ...(typeof entry.account === 'string' && { account: entry.account }) }];
  }).slice(-MAX_DELETES);
}

/** Where the deletions are kept: this device's online data. */
export interface DeleteStore {
  read(): readonly BookDelete[];
  write(deletes: readonly BookDelete[]): void;
}

/**
 * The saved books the GM gave up (a player removed, a campaign deleted, its link renewed), deleted on the
 * table server: asked for at once, kept in this device's data until the server confirmed them, and asked for
 * again after a while, at the next start of Atlas too. A deletion is the account's that asked for it, and
 * waits while another is signed in: the server would answer that one that it keeps nothing of its own there.
 * One asked for while nobody was known to be signed in goes with the next account that is.
 */
export class BookDeletes {
  private trying = false;
  /** One was added while the others were asked for: they are gone through again. */
  private again = false;

  /** `account`: the id of the account signed in, or null while there is none or it is not known yet. */
  constructor(private readonly routes: Pick<BookRoutes, 'remove'>, private readonly store: DeleteStore, private readonly account: () => string | null) {}

  /** Deletes a player's saved book at the table of `code`, or every book saved there. */
  add(code: string, player?: string): void {
    const account = this.account();
    const others = this.store.read().filter((kept) => kept.code !== code || (kept.player !== player && player !== undefined));
    this.store.write([...others, { code, ...(player !== undefined && { player }), ...(account !== null && { account }) }].slice(-MAX_DELETES));
    void this.retry();
  }

  /** Asks the server for every deletion it has not taken, one after the other. */
  async retry(): Promise<void> {
    this.again = this.trying;
    if (this.trying) return;
    this.trying = true;
    try {
      const account = this.account();
      for (const wanted of this.store.read()) {
        if (account === null || (wanted.account ?? account) !== account) continue;
        // An older server keeps no books, and one that does not know the table for this account keeps none of its.
        if ((await this.routes.remove(wanted.code, wanted.player)) !== 'later') this.store.write(this.store.read().filter((kept) => kept !== wanted));
      }
    } finally {
      this.trying = false;
    }
    if (this.again) await this.retry();
  }
}

let current: BookDeletes | null = null;

/** Deletes a player's saved book at the table of `code`, or every book saved there; nothing where no code is given or online play is not loaded. */
export function forgetSavedBooks(code: string | null, player?: string): void {
  if (code !== null) current?.add(code, player);
}

/** Makes the deletions `store` keeps this device's, asked of Atlas's table server with `account` now and every `DELETE_AGAIN_MS`; returns what stops that. */
export function keepBookDeletes(account: BookAccount & { id(): string | null }, store: DeleteStore, http: Http = obsidianHttp, timers: Timers = companionTimers()): () => void {
  const deletes = new BookDeletes(new BookRoutes(http, RELAY_ORIGIN, account), store, () => account.id());
  current = deletes;
  void deletes.retry();
  const stop = every(timers, DELETE_AGAIN_MS, () => void deletes.retry());
  return () => {
    stop();
    if (current === deletes) current = null;
  };
}
