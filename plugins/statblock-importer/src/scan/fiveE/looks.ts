import type { Rect, ScanPart, TextLook } from '../scanTypes';

/**
 * The second looks of a statblock, as its reading meets them. A reading asks only about what it
 * could not make sure of: a number, or (with a `kind`) a word, a heading or a name. A place no look
 * was taken at is noted as wanted, so the same reading that uses the looks also says which to take.
 */

/** What a second look read at a place, or null where none was taken. */
export type Look = () => string | null;

/** A place a look is wanted at; without a `kind` it is looked at as a number. */
export interface WantedLook extends Rect {
  readonly kind?: TextLook;
}

/** The look nobody took. */
export const NO_LOOK: Look = () => null;

/** A place is worth a look from this many pixels each way. */
const SMALLEST_SIDE = 4;

function keyOf(rect: Rect, kind: TextLook | undefined): string {
  return `${kind ?? ''}:${rect.x0},${rect.y0},${rect.x1},${rect.y1}`;
}

/** The rectangle around some words, on whole pixels; null without words. */
export function spanOf(words: readonly Rect[]): Rect | null {
  if (!words.length) return null;
  return {
    x0: Math.floor(Math.min(...words.map((word) => word.x0))),
    y0: Math.floor(Math.min(...words.map((word) => word.y0))),
    x1: Math.ceil(Math.max(...words.map((word) => word.x1))),
    y1: Math.ceil(Math.max(...words.map((word) => word.y1))),
  };
}

export class Looks {
  private readonly taken = new Map<string, string>();
  private readonly asked = new Map<string, WantedLook>();

  constructor(parts: readonly ScanPart[] = []) {
    for (const part of parts) {
      for (const look of part.looks ?? []) this.taken.set(keyOf(look.rect, look.kind), look.text);
    }
  }

  /**
   * The look at a place, which is asked for when someone calls it; a place too small to hold a
   * number is never looked at. Without a `kind` the place is looked at as a number.
   */
  at(place: Rect | null, kind?: TextLook): Look {
    if (!place || place.x1 - place.x0 < SMALLEST_SIDE || place.y1 - place.y0 < SMALLEST_SIDE) return NO_LOOK;
    const key = keyOf(place, kind);
    return () => {
      const text = this.taken.get(key);
      if (text === undefined) this.asked.set(key, kind ? { x0: place.x0, y0: place.y0, x1: place.x1, y1: place.y1, kind } : place);
      return text ?? null;
    };
  }

  /** The places asked about that no look was taken at, in the order they were first asked. */
  wanted(): WantedLook[] {
    return [...this.asked.values()];
  }
}
