import type { RestRequest } from '../../../recovery/restOffer';
import type { TakenRest } from './restGate.ts';

export interface RestingPorts {
  take(path: string, character: string, request: RestRequest): Promise<TakenRest>;
  /** The character took the rest: whatever else still waits for this one of theirs is over. */
  taken(character: string, button: string): void;
}

/** Names as people compare them: two templates' "Long rest" are one rest. */
export const sameRest = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The one way a character at the table rests, whether its player asked and the GM approved, the GM
 * called the rest, or approved many at once: one rest after the other, since a rest may write into
 * another character's note, and each reads its notes as the one before it left them. The same rest
 * asked for again while it is being taken is that rest, and is not taken twice.
 */
export class Resting {
  private readonly now = new Map<string, Promise<TakenRest>>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly ports: RestingPorts) {}

  isTaking(character: string, button: string): boolean {
    return this.now.has(keyOf(character, button));
  }

  take(path: string, character: string, request: RestRequest): Promise<TakenRest> {
    const key = keyOf(character, request.button);
    const held = this.now.get(key);
    if (held !== undefined) return held;
    const taken = this.last.then(() => this.ports.take(path, character, request)).catch((error: unknown): TakenRest => {
      console.error('[Atlas] Taking a rest failed:', error);
      return 'refused';
    }).then((outcome) => {
      this.now.delete(key);
      if (outcome === 'done') this.ports.taken(character, request.button);
      return outcome;
    });
    this.now.set(key, taken);
    this.last = taken;
    return taken;
  }
}

const keyOf = (character: string, button: string): string => JSON.stringify([character, button]);
