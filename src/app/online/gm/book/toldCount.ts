import { ALL_PLAYERS, isToldType, type GmMessage } from '../../protocol/index.ts';

/** The last number given a player, and what the whole book that was given it reads, while nothing else was given one since. */
interface Last {
  readonly at: number;
  readonly reading: string | null;
}

/**
 * How new what each player's page was told of their own book is (`Told`): one number a player, raised for every
 * message that changes what their page holds of that book and for every settling of writes that waited on the
 * server, as `max(last + 1, clock)`, so it goes on rising from one table to the next. A whole book that reads as
 * the last thing told keeps its number (`book`): only sent again, it is not newer, and a saved book is not saved
 * anew for its number alone. The books of players who are away are counted here too.
 */
export class ToldCount {
  private readonly last = new Map<string, Last>();

  constructor(private readonly clock: () => number) {}

  /** The number of a message that changes what `player`'s page holds of their own book, or of a settling. */
  next(player: string): number {
    const at = this.after(player);
    this.last.set(player, { at, reading: null });
    return at;
  }

  /** The number of a whole book of `player`'s that reads `reading`: the last one where that was given such a book and none was given since, else the next. */
  book(player: string, reading: string): number {
    const last = this.last.get(player);
    if (last?.reading === reading) return last.at;
    const at = this.after(player);
    this.last.set(player, { at, reading });
    return at;
  }

  /**
   * The relay was told `at` of `player`, by this Atlas or another, maybe one whose clock was ahead: what is told from now on
   * goes above it. True only if the relay knows a newer number. Our own last number leaves the book and its reading unchanged.
   */
  above(player: string, at: number): boolean {
    if (at <= (this.last.get(player)?.at ?? 0)) return false;
    this.last.set(player, { at, reading: null });
    return true;
  }

  /** `body` as sent to `to`: numbered where it changes what a page holds of its player's own book and carries no number yet. */
  stamped(body: GmMessage, to: string): GmMessage {
    return isToldType(body.t) && !('at' in body) && to !== ALL_PLAYERS ? Object.assign({}, body, { at: this.next(to) }) : body;
  }

  private after(player: string): number {
    return Math.max((this.last.get(player)?.at ?? 0) + 1, Math.floor(this.clock()));
  }
}
