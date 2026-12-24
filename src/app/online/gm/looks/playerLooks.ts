import type { AssetRef, SharedLooks } from '../../protocol/index.ts';
import { lookSource } from '../../../tokenLooks/lookSource';
import type { ShownLook } from '../../../tokenLooks/shownLook';
import type { TokenEntity } from '../../../types';
import type { PacerClock } from '../../marks/index.ts';
import type { FileStamp } from '../artRefs.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { SeatSource } from '../seatSource.ts';
import { TokenArtRefs } from '../tokenArt.ts';
import type { VaultImage } from '../TokenShare.ts';
import { LookPictures } from './lookPictures.ts';
import { LookTable } from './LookTable.ts';

/**
 * How long a token is told in its last look and art while the next ones are read. A read ends within moments, also where
 * it fails; one that never ends (the store does not answer) must not leave a token in an old look for good.
 */
export const LONGEST_READ_MS = 10_000;

export interface PlayerLooksPorts extends PacerClock {
  readImage(path: string): Promise<VaultImage | null>;
  readonly stored?: AssetStoring | undefined;
  readonly pictureStamp?: FileStamp | undefined;
  /** Whose tokens are whose; without it no token has an owner. */
  readonly seats?: Partial<Pick<SeatSource, 'ownerOf'>> | undefined;
  randomId(): string;
}

/** What a list tells of how a token looks, whatever form its ring takes. */
interface Worn {
  readonly art: AssetRef | null;
  readonly video?: AssetRef;
  readonly ring: unknown;
  readonly look?: string;
  readonly lookColour?: string;
}

/** A token of the scene, the picture it shows, and what a list tells of it as far as that is read. */
interface Told<T extends Worn> {
  readonly token: TokenEntity;
  readonly imagePath: string | undefined;
  readonly told: T;
}

/** What a token was last told with once all of it was read, and since when its next is being read. */
interface Kept<T> {
  readonly told: T;
  readonly owner: string | undefined;
  readonly readingSince: number | null;
}

/**
 * How the tokens of one list look to players: their art, the pictures of their looks and the table that names them, each
 * read in the background. While a token's next ones are read it is told as it was last, look and art together, so a look
 * or art a token is told without is one it has not (`SharedLooks.keeps`). That is kept only of a token of the last list
 * that is still its owner's: one hidden, deleted or given to another player is told as far as it is read.
 */
export class PlayerLooks<T extends Worn> {
  private readonly arts: TokenArtRefs;
  private readonly pictures: LookPictures;
  private readonly table: LookTable;
  /** By GM id. */
  private kept: ReadonlyMap<string, Kept<T>> = new Map();
  private recheck: number | undefined;

  /** `again` works the list out anew; `ringOn` answers the ring `worn` had on `now`, whose size may be another. */
  constructor(private readonly ports: PlayerLooksPorts, private readonly again: () => void, private readonly ringOn: (worn: T, now: T) => T['ring'] = (worn) => worn.ring) {
    const read = (path: string): Promise<VaultImage | null> => ports.readImage(path);
    this.arts = new TokenArtRefs(read, again, ports.stored);
    this.pictures = new LookPictures(read, again, ports.stored, ports.pictureStamp);
    this.table = new LookTable(() => ports.randomId(), this.pictures.of);
  }

  /** Forgets every picture and what tokens were told: a new scene, or references that go out another way now. */
  clear(): void {
    this.arts.clear();
    this.pictures.clear();
    this.table.clear();
    this.kept = new Map();
    this.cancelRecheck();
  }

  /** Before a list is worked out: pictures whose file changed are read again. */
  refresh(): void {
    if (this.pictures.stale()) this.table.clear();
  }

  readonly art = (path: string): AssetRef | null => this.arts.art(path);
  readonly video = (path: string): AssetRef | null => this.arts.video(path);

  /** The look a token wears, and its name in the table; no name for one drawn as Atlas always drew it and while it is read. */
  readonly look = (token: TokenEntity): { readonly shown: ShownLook; readonly name: string | undefined } => {
    const shown = lookSource.shownLook(token);
    return { shown, name: this.table.nameOf(shown) };
  };

  /** What players are told of all tokens of a list, in its order: each with its last look and art while the next are read. */
  keep(list: readonly Told<T>[]): T[] {
    const now = this.ports.now();
    const kept = new Map<string, Kept<T>>();
    let until = Number.POSITIVE_INFINITY;
    const tokens = list.map(({ token, imagePath, told }) => {
      const owner = this.ports.seats?.ownerOf?.(token.id, token);
      if (this.isRead(token, imagePath)) {
        kept.set(token.id, { told, owner, readingSince: null });
        return told;
      }
      const last = this.kept.get(token.id);
      const readingSince = last?.readingSince ?? now;
      if (last === undefined || last.owner !== owner || now - readingSince >= LONGEST_READ_MS) return told;
      kept.set(token.id, { ...last, readingSince });
      until = Math.min(until, readingSince + LONGEST_READ_MS);
      return this.dressed(told, last.told);
    });
    this.kept = kept;
    this.cancelRecheck();
    if (until < Number.POSITIVE_INFINITY) {
      this.recheck = this.ports.setTimer(() => {
        this.recheck = undefined;
        this.again();
      }, until - now);
    }
    return tokens;
  }

  /** The table of the looks `tokens` name (`LookTable.tableOf`). */
  tableOf(tokens: readonly T[]): { readonly table: SharedLooks; readonly wear: (token: T) => T } {
    return this.table.tableOf(tokens);
  }

  private isRead(token: TokenEntity, imagePath: string | undefined): boolean {
    return (imagePath === undefined || !this.arts.pending(imagePath)) && this.table.isRead(lookSource.shownLook(token));
  }

  /** `now` in the look and art of `worn`. */
  private dressed(now: T, worn: T): T {
    const { art, video, look, lookColour } = worn;
    const dressed = { ...now, art, ring: this.ringOn(worn, now), video, look, lookColour };
    for (const key of ['video', 'look', 'lookColour'] as const) if (dressed[key] === undefined) delete dressed[key];
    return dressed;
  }

  private cancelRecheck(): void {
    if (this.recheck !== undefined) this.ports.clearTimer(this.recheck);
    this.recheck = undefined;
  }
}
