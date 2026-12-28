import { UPDATE_PRIORITY, type Ticker } from 'pixi.js';

/**
 * Hands over a pointer's moves at most once per display frame: the last one, right before the
 * frame is worked out, since callbacks of interaction priority run before the ticker's others.
 *
 * A browser holds moves for the next frame by itself, but it lets go of the one it holds as soon as a
 * key event comes in, and a held key repeats (40 times a second on some desktops): with the peek
 * key held a drag worked out sight and light more than twice for every frame it showed. What is
 * drawn stands where it would without this: at the pointer's last move before the frame. Hand it
 * what a move came to, never PIXI's event: that is used again for the next one.
 */
export class FrameMoves<Move> {
  private pending: Move | null = null;
  private waitsOn: Ticker | null = null;

  /** `ticker` is the canvas's, asked for at every move; without a running one a move is handed over at once. */
  constructor(private readonly ticker: () => Ticker | undefined, private readonly handle: (move: Move) => void) {}

  add(move: Move): void {
    this.pending = move;
    const ticker = this.ticker();
    if (!ticker?.started) {
      this.flush();
      return;
    }
    if (this.waitsOn) return;
    this.waitsOn = ticker;
    ticker.add(this.flush, undefined, UPDATE_PRIORITY.INTERACTION);
  }

  /** Hands over the move still waiting, if any: on the frame, and before what ends the gesture. */
  readonly flush = (): void => {
    this.waitsOn?.remove(this.flush);
    this.waitsOn = null;
    const move = this.pending;
    this.pending = null;
    if (move !== null) this.handle(move);
  };

  /** Forgets the move still waiting: the gesture is over. */
  clear(): void {
    this.waitsOn?.remove(this.flush);
    this.waitsOn = null;
    this.pending = null;
  }
}
