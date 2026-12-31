import type { App } from 'obsidian';
import { CampaignPlayers } from '../../../campaigns/players/CampaignPlayers';
import { linkOf, readPlayers } from '../../../campaigns/players/playersFile';
import { onTokensDeleted } from '../../../services/tokenDeletes';
import { runInBackground } from '../../../utils/backgroundTask';
import { characterTagOf } from './characterSheet.ts';
import { isCharacterTag, isRecord, PLAYER_ID_PATTERN, TABLE_CODE_PATTERN } from '../../protocol/index.ts';
import { companionTimers, every, type Timers } from '../companionTimers.ts';
import type { Http } from '../../../account/http.ts';
import { obsidianHttp } from '../../../account/obsidianHttp.ts';
import { RELAY_ORIGIN } from '../servers.ts';
import { BookRoutes, type BookAccount } from './bookRoutes.ts';

/** A deletion of saved books the server has not taken yet: of one player's book at a table's code, or of every book there. */
export interface BookDelete {
  readonly code: string;
  readonly player?: string;
  readonly characterTag?: string;
}

/** How often deletions the server has not taken are asked for again. */
export const DELETE_AGAIN_MS = 10 * 60_000;
/** The most deletions kept; the oldest go first. */
const MAX_DELETES = 200;

/** The deletions this device's data keeps, each field checked. */
export function readBookDeletes(value: unknown): BookDelete[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): BookDelete[] => {
    if (!isRecord(entry) || typeof entry.code !== 'string' || !TABLE_CODE_PATTERN.test(entry.code)) return [];
    if (entry.player !== undefined && (typeof entry.player !== 'string' || !PLAYER_ID_PATTERN.test(entry.player))) return [];
    if (entry.characterTag !== undefined) {
      if (typeof entry.player !== 'string' || !isCharacterTag(entry.characterTag)) return [];
      return [{ code: entry.code, player: entry.player, characterTag: entry.characterTag }];
    }
    return [{ code: entry.code, ...(typeof entry.player === 'string' && { player: entry.player }) }];
  }).slice(-MAX_DELETES);
}

/** Where the deletions are kept: this device's online data. */
export interface DeleteStore {
  read(): readonly BookDelete[];
  write(deletes: readonly BookDelete[]): void;
}

/**
 * The saved books the GM gave up (a player removed, a campaign deleted, its link renewed), deleted on the
 * table server: asked for at once with the account signed in then, kept in this device's data until the
 * server confirmed them, and asked for again after a while, at the next start of Atlas too. The server says
 * whose a code is: a deletion it refuses as another account's waits until that account asks.
 */
export class BookDeletes {
  private trying = false;
  /** One was added while the others were asked for: they are gone through again. */
  private again = false;

  constructor(private readonly routes: Pick<BookRoutes, 'remove'>, private readonly store: DeleteStore) {}

  /** Deletes a player's saved book at the table of `code`, or every book saved there. */
  add(code: string, player?: string): void {
    const others = this.store.read().filter((kept) => kept.code !== code || (kept.player !== player && player !== undefined));
    this.store.write([...others, { code, ...(player !== undefined && { player }) }].slice(-MAX_DELETES));
    void this.retry();
  }

  character(code: string, player: string, characterTag: string, remove: boolean): void {
    const list = this.store.read();
    const matches = (entry: BookDelete): boolean => entry.code === code && entry.player === player && entry.characterTag === characterTag;
    if (!remove) {
      if (list.some(matches)) this.store.write(list.filter((entry) => !matches(entry)));
      return;
    }
    const covered = list.some((entry) => entry.code === code && entry.characterTag === undefined && (entry.player === undefined || entry.player === player));
    if (covered || list.some(matches)) return;
    this.store.write([...list, { code, player, characterTag }].slice(-MAX_DELETES));
    void this.retry();
  }

  /** Asks the server for every deletion it has not taken, one after the other. */
  async retry(): Promise<void> {
    this.again = this.trying;
    if (this.trying) return;
    this.trying = true;
    try {
      for (const wanted of this.store.read()) {
        if (!this.store.read().includes(wanted)) continue;
        if (await this.routes.remove(wanted.code, wanted.player, wanted.characterTag)) this.store.write(this.store.read().filter((kept) => kept !== wanted));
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

export function characterOwnerChanged(code: string | null, id: string, before?: string, after?: string): void {
  if (code === null || !current) return;
  const tag = characterTagOf(code, id);
  if (after !== undefined) current.character(code, after, tag, false);
  if (before !== undefined && before !== after) current.character(code, before, tag, true);
}

export function followCharacterDeletes(app: App): () => void {
  return onTokensDeleted(app, (ids) => {
    const files = CampaignPlayers.forApp(app);
    if (!files) return;
    runInBackground(files.whenLoaded().then(() => {
      for (const file of files.entries()) {
        const code = linkOf(file);
        if (code === null) continue;
        for (const player of readPlayers(file)) {
          for (const id of player.characters) if (ids.has(id)) characterOwnerChanged(code, id, player.id);
        }
      }
    }), 'Removing deleted characters from saved sheets');
  });
}

/** Makes the deletions `store` keeps this device's, asked of Atlas's table server with `account` now and every `DELETE_AGAIN_MS`; returns what stops that. */
export function keepBookDeletes(account: BookAccount, store: DeleteStore, http: Http = obsidianHttp, timers: Timers = companionTimers()): () => void {
  const deletes = new BookDeletes(new BookRoutes(http, RELAY_ORIGIN, account), store);
  current = deletes;
  void deletes.retry();
  const stop = every(timers, DELETE_AGAIN_MS, () => void deletes.retry());
  return () => {
    stop();
    if (current === deletes) current = null;
  };
}
