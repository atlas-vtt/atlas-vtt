import type { RestRequest } from '../../../recovery/restOffer';
import type { TakenRest } from './restGate.ts';

/** How a rest at the table ended: as Atlas took it, or `dropped` before its turn came, since nobody asked for it any longer or the table was over. */
export type RestEnd = TakenRest | 'dropped';

export interface RestingPorts {
  take(path: string, character: string, request: RestRequest): Promise<TakenRest>;
  /** The character took the rest: whatever else still waits for this one of theirs is over. */
  taken(character: string, button: string): void;
}

/** A rest that waits for its turn, or is being taken. */
interface HeldRest {
  /** Whether each that asked for it still does: one is enough. */
  readonly asks: (() => boolean)[];
  readonly end: Promise<RestEnd>;
  isBeingTaken: boolean;
  /** How it ended before its turn: `done` where the GM gave it by hand, `dropped` where one asked for later took its place. It stays ended, though those who asked for it might again. */
  over: 'done' | 'dropped' | null;
}

/** Names as people compare them: two templates' "Long rest" are one rest. */
export const sameRest = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The one way a character at the table rests, whether its player asked and the GM approved, the GM
 * called the rest, or approved many at once: one rest after the other, since a rest may write into
 * another character's note, and each reads its notes as the one before it left them. The same rest
 * asked for again while it is held is that rest, and is not taken twice. What waits is looked at
 * anew when its turn comes: it is dropped where nobody asks for it any longer, where the GM gave
 * the character this rest by hand meanwhile (`restedByHand`) and once the table is over (`stop`).
 */
export class Resting {
  private readonly held = new Map<string, HeldRest>();
  private last: Promise<unknown> = Promise.resolve();
  private isOver = false;

  constructor(private readonly ports: RestingPorts) {}

  /** Whether the character is about to take the rest, or is taking it. */
  isTaking(character: string, button: string): boolean {
    const rest = this.held.get(keyOf(character, button));
    return rest !== undefined && this.isDue(rest);
  }

  /** The character takes the rest once those before it are taken, if `asks` still holds then. */
  take(path: string, character: string, request: RestRequest, asks: () => boolean = () => true): Promise<RestEnd> {
    const key = keyOf(character, request.button);
    const same = this.held.get(key);
    if (same !== undefined && this.isDue(same)) {
      same.asks.push(asks);
      return same.end;
    }
    if (same !== undefined) same.over = 'dropped';
    const rest: HeldRest = { asks: [asks], isBeingTaken: false, over: null, end: this.last.then(() => this.inTurn(key, rest, path, character, request)) };
    this.held.set(key, rest);
    this.last = rest.end.catch(() => undefined);
    return rest.end;
  }

  /** The GM gave the character the rest by hand: the same one that waits here goes with it. False where that rest is the one being taken here. */
  restedByHand(character: string, button: string): boolean {
    const key = keyOf(character, button);
    const rest = this.held.get(key);
    if (rest === undefined) return true;
    if (rest.isBeingTaken) return false;
    rest.over = 'done';
    this.held.delete(key);
    return true;
  }

  /** The table is over: the rest being taken is finished, and none that waits is. */
  stop(): void {
    this.isOver = true;
  }

  private isDue(rest: HeldRest): boolean {
    return rest.isBeingTaken || (!this.isOver && rest.asks.some((asks) => asks()));
  }

  private async inTurn(key: string, rest: HeldRest, path: string, character: string, request: RestRequest): Promise<RestEnd> {
    if (rest.over !== null) return rest.over;
    rest.isBeingTaken = this.isDue(rest);
    const outcome = rest.isBeingTaken ? await this.taking(path, character, request) : 'dropped';
    this.held.delete(key);
    if (outcome === 'done') this.ports.taken(character, request.button);
    return outcome;
  }

  private async taking(path: string, character: string, request: RestRequest): Promise<TakenRest> {
    try {
      return await this.ports.take(path, character, request);
    } catch (error) {
      console.error('[Atlas] Taking a rest failed:', error);
      return 'refused';
    }
  }
}

const keyOf = (character: string, button: string): string => JSON.stringify([character, button]);
