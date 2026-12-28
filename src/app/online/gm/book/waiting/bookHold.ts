/**
 * The players whose page is told nothing of their book but answers: from the first of their writes that
 * waited on the server until their whole book goes out, which may be a while after the last was made,
 * as the world map or the quests are read first. What a page is told of itself meanwhile must not say how
 * new its book is, since parts of it were left out.
 */
export class BookHold {
  private readonly holds = new Map<string, 'making' | 'book'>();

  constructor(private readonly isOnline: (player: string) => boolean) {}

  /** Their writes are made from now on (`making`), or all were, and their whole book ends it. */
  readonly hold = (player: string, making: boolean): void => {
    if (making) this.holds.set(player, 'making');
    else if (!this.isOnline(player)) this.end(player);
    else if (this.holds.has(player)) this.holds.set(player, 'book');
  };

  /** Whether `to` is held as a message of the type `t` is about to go to them: the whole book, once their writes are made, ends it. */
  heldAt(t: string, to: string): boolean {
    if (t === 'book' && this.holds.get(to) === 'book') this.end(to);
    return this.holds.has(to);
  }

  /** They left the table, or are no player any more: what they get next begins with their whole book. */
  end(player: string): void {
    this.holds.delete(player);
  }
}
