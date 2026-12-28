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
import { LastTold } from './lastTold.ts';
import { LookPictures } from './lookPictures.ts';
import { LookTable } from './LookTable.ts';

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

/**
 * How the tokens of one list look to players: their art, the pictures of their looks and the table that names them, each
 * read in the background, a token told as it was last meanwhile (`LastTold`).
 */
export class PlayerLooks<T extends Worn> {
  private readonly arts: TokenArtRefs;
  private readonly pictures: LookPictures;
  private readonly table: LookTable;
  private readonly last: LastTold<T>;

  /** `again` works the list out anew; `ringOn` answers the ring `worn` had on `now`, whose size may be another. */
  constructor(private readonly ports: PlayerLooksPorts, again: () => void, private readonly ringOn: (worn: T, now: T) => T['ring'] = (worn) => worn.ring) {
    const read = (path: string): Promise<VaultImage | null> => ports.readImage(path);
    this.arts = new TokenArtRefs(read, again, ports.stored);
    this.pictures = new LookPictures(read, again, ports.stored, ports.pictureStamp);
    this.last = new LastTold(ports, again, (now, last) => this.dressed(now, last));
    this.table = new LookTable(() => ports.randomId(), this.pictures.of);
  }

  /** Forgets every picture and what tokens were told: a new scene, or references that go out another way now. */
  clear(): void {
    this.arts.clear();
    this.pictures.clear();
    this.table.clear();
    this.last.keep([]);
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

  /** What players are told of all tokens of a list, in its order: each with its last look and art while the next are read (`LastTold`). */
  keep(list: readonly Told<T>[]): T[] {
    return this.last.keep(list.map(({ token, imagePath, told }) => ({ key: token.id, owner: this.ports.seats?.ownerOf?.(token.id, token), read: this.isRead(token, imagePath), told })));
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
}
