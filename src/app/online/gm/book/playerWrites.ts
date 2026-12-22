import { writeNumber, type GmMessage } from '../../protocol/index.ts';

type Body = Record<string, unknown>;

export interface PlayerWritesPorts {
  send(body: GmMessage, to: string): void;
  /** Whether the player is within their rate; counts the write. */
  take(player: string): boolean;
  /** Writes it: false where it is refused at once, else `done` hears once whether it was written. `mayWrite`: whether the player may write now, where that is known. */
  write(from: string, body: Body, done: (taken: boolean) => void, mayWrite?: boolean): boolean;
  /** The player is owed their whole book. */
  owe(player: string): void;
}

/**
 * What players write into their books, as it comes in: within their rate, and kept until the quests and
 * characters it is checked against are read. A page that numbers its writes is told what became of each,
 * once that is known, and keeps one that came too fast to send it again; whoever's write is refused is
 * owed their whole book.
 */
export class PlayerWrites {
  /** The writes that came before the first pass (a page sends what waited as soon as it reaches the GM); null from then on. */
  private early: { readonly from: string; readonly body: Body }[] | null = [];

  constructor(private readonly ports: PlayerWritesPorts) {}

  receive(from: string, body: Body): void {
    const n = writeNumber(body);
    if (this.ports.take(from)) {
      if (this.early === null) this.write(from, body);
      else this.early.push({ from, body });
    } else if (n === null) this.ports.owe(from);
    else this.ports.send({ t: 'book-taken', n, outcome: 'later' }, from);
  }

  /** Whether writes wait for the first pass. */
  waits(): boolean {
    return this.early !== null && this.early.length > 0;
  }

  /** What they are checked against is read: they are written. Their players were there when they arrived and their page may have let go of them, so leaving since loses nothing. */
  ready(isKnown: (player: string) => boolean): void {
    const early = this.early ?? [];
    this.early = null;
    for (const { from, body } of early) this.write(from, body, isKnown(from));
  }

  private write(from: string, body: Body, mayWrite?: boolean): void {
    const n = writeNumber(body);
    const tell = (taken: boolean): void => {
      if (n !== null) this.ports.send({ t: 'book-taken', n, outcome: taken ? 'taken' : 'refused' }, from);
    };
    if (this.ports.write(from, body, tell, mayWrite)) return;
    this.ports.owe(from);
    tell(false);
  }
}
