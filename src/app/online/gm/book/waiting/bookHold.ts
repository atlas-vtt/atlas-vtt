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

  /** Whether their writes are made, or wait to be settled: their book holds what the server may still hand out, so it neither goes nor is saved. */
  isMaking(player: string): boolean {
    return this.holds.get(player) === 'making';
  }

  /** They left the table: what they get next begins with their whole book, but none goes while their writes are made or wait to be settled, also to a page of theirs that joins anew. */
  left(player: string): void {
    if (!this.isMaking(player)) this.end(player);
  }

  /** They are no player any more, or nothing more is made: what they get next begins with their whole book. */
  end(player: string): void {
    this.holds.delete(player);
  }
}
