import type { AssetStoring } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from './noteLinkGate.ts';
import { keyOf, readLinked } from './NoteLinks.ts';

/** How long reads go on in one stretch before the main thread is let go of for a moment. */
const STRETCH_MS = 8;

/**
 * How long one save reads: no note is begun once `open` no longer holds, and none is waited for once
 * `closed` settled; every note left out so is counted in `missed`. Without `closed` a read is waited for
 * however long it takes.
 */
export interface ReadSpan {
  open(): boolean;
  readonly closed?: Promise<void>;
  missed: number;
}

/** What `waited` settles to, or undefined where `span` closes first. */
export function withinSpan<T>(waited: Promise<T>, span: ReadSpan): Promise<T | undefined> {
  return span.closed === undefined ? waited : Promise.race([waited, span.closed.then(() => undefined)]);
}

export interface LinkedNoteReadsPorts extends Timers {
  readonly gate: NoteLinkGate;
  /** How the files the notes show are stored for players; without it they show none. */
  readonly stored?: AssetStoring | undefined;
}

/**
 * The notes links lead to as players read them (`NoteLinkGate.read`), read once for every player's saved
 * book and kept until the gate says a link may lead elsewhere or a note reads otherwise. Reads go one after
 * the other, and after every few milliseconds of them the main thread is let go of, so a vault of many
 * linked notes never holds it up.
 */
export class LinkedNoteReads {
  private readings = new Map<string, Promise<LinkedReading | null>>();
  private tail: Promise<unknown> = Promise.resolve();
  /** When the current stretch of reads began, and when the last read was done: a stretch goes on while one read follows another. */
  private stretch = -Infinity;
  private lastDone = -Infinity;
  private stopGate: (() => void) | null = null;
  /** The gate's changes counted: what was read before the last one may read otherwise now. */
  changes = 0;

  constructor(private readonly ports: LinkedNoteReadsPorts) {}

  start(): void {
    this.stopGate ??= this.ports.gate.onChange(() => {
      this.readings = new Map();
      this.changes += 1;
    });
  }

  /** Stops following the gate. What was read stays, for what Obsidian sends as it closes (`SavedBooks.close`). */
  stop(): void {
    this.stopGate?.();
    this.stopGate = null;
  }

  /** The note at `place` as players read it now; null where it is gone, not one they may read, or left out by `span`. */
  async read(place: NotePlace, span: ReadSpan): Promise<LinkedReading | null> {
    const key = keyOf(place);
    let reading = this.readings.get(key);
    if (reading === undefined && span.open()) {
      reading = this.after(place);
      this.readings.set(key, reading);
    }
    const read = reading === undefined ? undefined : await withinSpan(reading, span);
    if (read !== undefined) return read;
    span.missed += 1;
    return null;
  }

  private after(place: NotePlace): Promise<LinkedReading | null> {
    const turn = this.tail.then(async () => {
      await this.breathe();
      const reading = await readLinked(this.ports.gate, place, this.ports.stored);
      this.lastDone = this.ports.now();
      return reading;
    });
    this.tail = turn;
    return turn;
  }

  /** Lets go of the main thread for a moment once reads went on one after the other for a stretch. */
  private async breathe(): Promise<void> {
    const now = this.ports.now();
    if (now - this.lastDone > STRETCH_MS) this.stretch = now;
    if (now - this.stretch < STRETCH_MS) return;
    await new Promise<void>((resolve) => this.ports.setTimer(resolve, 0));
    this.stretch = this.ports.now();
  }
}
