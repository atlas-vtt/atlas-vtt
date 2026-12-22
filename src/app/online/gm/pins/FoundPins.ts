import { isRecord } from '../../protocol/index.ts';
import type { GmLogEntry } from '../log/logEntries.ts';
import { foundPinKey } from './foundPinKey.ts';

/** The most found pins a table remembers; past it the first found may be found again. */
export const MAX_FOUND_PINS = 1000;
/** The longest text of a find as kept: a scene file's path, the longest of them, fits. */
const MAX_TEXT = 1000;

/** A readable pin a player found: who and when, and the scene file it is saved in and its id there. `id`: what players know the find by, the log's line of it too. */
export interface PinFind {
  readonly id: string;
  readonly at: number;
  readonly who: string;
  readonly name: string;
  readonly map: string;
  readonly pin: string;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_TEXT;

/** A find as kept with the table, or null for one that cannot be read. */
function readFind(value: unknown): PinFind | null {
  if (!isRecord(value) || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
  const { id, at, who, name, map, pin } = value;
  return isText(id) && isText(who) && isText(name) && isText(map) && isText(pin) ? { id, at, who, name, map, pin } : null;
}

/** The find a log's line tells of; null for any other line. */
export function findOf(entry: GmLogEntry): PinFind | null {
  if (entry.kind !== 'found' || entry.pin === undefined) return null;
  const { id, at, who, name, pin: { map, pin } } = entry;
  return { id, at, who, name, map, pin };
}

/**
 * The readable pins the players of one table found, each once, by the first to open it: a record of its
 * own beside the log, so a pin stays found when the log shows no line of it, the GM took the line out or
 * emptied the log, or later lines pushed it out.
 */
export class FoundPins {
  private readonly finds = new Map<string, PinFind>();

  /** `saved`: the finds as kept with the table; `logged`: its log, whose lines tell of finds too (all there was before the record). */
  constructor(saved: unknown, logged: readonly GmLogEntry[]) {
    for (const find of [...(Array.isArray(saved) ? saved.map(readFind) : []), ...logged.map(findOf)]) if (find !== null) this.add(find);
  }

  /** Remembers a find; the first of a pin stands. */
  add(find: PinFind): void {
    const key = foundPinKey(find.map, find.pin);
    if (this.finds.has(key)) return;
    this.finds.set(key, find);
    if (this.finds.size > MAX_FOUND_PINS) this.finds.delete(this.finds.keys().next().value!);
  }

  /** The find of a pin, or undefined while nobody has found it. */
  of(map: string, pin: string): PinFind | undefined {
    return this.finds.get(foundPinKey(map, pin));
  }

  /** What each found pin's find is known by, by `foundPinKey`. */
  ids(): Map<string, string> {
    return new Map([...this.finds].map(([key, { id }]) => [key, id]));
  }

  /** The finds as kept with the table, the first found first. */
  saved(): readonly PinFind[] {
    return [...this.finds.values()];
  }
}
